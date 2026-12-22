from sqlalchemy import literal_column, select, text as sql
from sqlalchemy.ext.asyncio import AsyncSession
from typing import List, Dict, Any, Optional
from loguru import logger

from core.memory.database import AsyncSessionLocal
from core.memory.schema import Conversation, Message

class ShortTermMemory:
    """
    Manages active conversation history.
    Provides methods to persist messages and retrieve context windows for the LLM.
    """
    
    async def add_message(self, conversation_id: str, role: str, content: str, tool_calls: Optional[dict] = None):
        """Persists a new message to the database."""
        async with AsyncSessionLocal() as session:
            try:
                # 1. Ensure conversation exists
                stmt = select(Conversation).where(Conversation.id == conversation_id)
                result = await session.execute(stmt)
                conv = result.scalar_one_or_none()
                
                if not conv:
                    title = content[:25] + "..." if len(content) > 25 else content
                    conv = Conversation(id=conversation_id, title=title)
                    session.add(conv)
                
                # 2. Add message
                msg = Message(
                    conversation_id=conversation_id,
                    role=role,
                    content=content,
                    tool_calls=tool_calls
                )
                session.add(msg)
                await session.commit()
            except Exception as e:
                logger.error(f"Failed to add message to memory: {e}")
                await session.rollback()

    async def save_turn(self, conversation_id: str, question: str, answer: str, *, source, since, facts=()):
        """Commit the pair together. A cancelled stream leaves no partial turn."""
        from datetime import datetime
        from core.memory.explicit import boundary
        from core.memory.schema import TurnUse, FactDetails
        from core.memory.revisions import temporary
        from uuid import uuid4
        async with AsyncSessionLocal.begin() as session:
            # Serialize the final boundary check and write with memory edits in SQLite.
            await session.execute(sql("BEGIN IMMEDIATE"))
            if await boundary(session) != since:
                return False
            if facts and await session.scalar(select(FactDetails.fact_id).where(
                    FactDetails.fact_id.in_(facts), FactDetails.expires <= datetime.utcnow())):
                return False
            conversation = await session.get(Conversation, conversation_id)
            if conversation is None:
                conversation = Conversation(id=conversation_id, title=question[:64], device_source=source)
                session.add(conversation)
            if conversation.device_source != source:
                raise ValueError("Conversation outside active project")
            conversation.updated_at = datetime.utcnow()
            user_id = str(uuid4())
            for role, text in (("user", question), ("assistant", answer)):
                mid = user_id if role == "user" else str(uuid4())
                message = Message(id=mid, conversation_id=conversation_id, role=role, content=text)
                session.add(message)
                session.add(TurnUse(message_id=mid, pair=user_id, facts=sorted(facts),
                                    hidden=int(temporary(question))))
        return user_id

    async def get_history(self, conversation_id: str, limit: Optional[int] = 10, *, source=None, since=None, dependencies=None) -> List[Dict[str, str]]:
        """Retrieves the last N messages for a conversation as a list of dicts."""
        async with AsyncSessionLocal() as session:
            try:
                if source is not None:
                    conversation = await session.get(Conversation, conversation_id)
                    if not conversation:
                        return []
                    if conversation.device_source != source:
                        return []
                stmt = (
                    select(Message)
                    .where(Message.conversation_id == conversation_id)
                    .order_by(Message.timestamp.desc(), literal_column("messages.rowid").desc())
                    .limit(limit)
                )
                if dependencies is not None:
                    from core.memory.revisions import independent_history
                    messages = await independent_history(session, stmt.limit(40), since, dependencies, limit)
                else:
                    messages = (await session.execute(stmt)).scalars().all()
                
                # Return in chronological order
                return [
                    {"role": msg.role, "content": msg.content} 
                    for msg in reversed(messages)
                ]
            except Exception as e:
                raise RuntimeError("Conversation history unavailable") from e

    async def get_conversations(self, source=None) -> List[Dict[str, Any]]:
        """Retrieves a list of all conversations."""
        async with AsyncSessionLocal() as session:
            try:
                stmt = select(Conversation).order_by(Conversation.updated_at.desc(), Conversation.created_at.desc())
                if source is not None:
                    stmt = stmt.where(Conversation.device_source == source)
                result = await session.execute(stmt)
                conversations = result.scalars().all()
                
                return [
                    {
                        "id": conv.id,
                        "title": conv.title,
                        "created_at": conv.created_at.isoformat() if conv.created_at else None
                    }
                    for conv in conversations
                ]
            except Exception as e:
                raise RuntimeError("Conversation list unavailable") from e

    async def update_conversation_title(self, conversation_id: str, new_title: str):
        """Updates the title of an existing conversation."""
        async with AsyncSessionLocal() as session:
            try:
                stmt = select(Conversation).where(Conversation.id == conversation_id)
                result = await session.execute(stmt)
                conv = result.scalar_one_or_none()
                if conv:
                    conv.title = new_title
                    await session.commit()
            except Exception as e:
                logger.error(f"Failed to update conversation title: {e}")
                await session.rollback()

    async def delete_conversation(self, conversation_id: str):
        """Deletes a conversation and all its messages."""
        async with AsyncSessionLocal() as session:
            try:
                # SQLAlchemy's cascade should handle messages if configured, 
                # but we'll do it explicitly if needed or rely on schema.
                from sqlalchemy import delete
                stmt = delete(Conversation).where(Conversation.id == conversation_id)
                await session.execute(stmt)
                await session.commit()
            except Exception as e:
                logger.error(f"Failed to delete conversation: {e}")
                await session.rollback()

    async def get_latest_conversation_id(self) -> Optional[str]:
        """Retrieves the ID of the most recently created conversation."""
        async with AsyncSessionLocal() as session:
            try:
                stmt = select(Conversation).order_by(Conversation.updated_at.desc(), Conversation.created_at.desc()).limit(1)
                result = await session.execute(stmt)
                conv = result.scalar_one_or_none()
                return conv.id if conv else None
            except Exception as e:
                logger.error(f"Failed to get latest conversation: {e}")
                return None

# Global instance
memory_manager = ShortTermMemory()
