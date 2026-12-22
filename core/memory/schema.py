from sqlalchemy import Integer, Column, String, DateTime, JSON, ForeignKey, Text
from sqlalchemy.orm import declarative_base, relationship
from datetime import datetime
import uuid

Base = declarative_base()

def generate_uuid():
    return str(uuid.uuid4())

class Conversation(Base):
    __tablename__ = "conversations"
    
    id = Column(String, primary_key=True, default=generate_uuid)
    title = Column(String, nullable=True)
    device_source = Column(String, default="desktop") # desktop, laptop, mobile
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    
    messages = relationship("Message", back_populates="conversation", cascade="all, delete-orphan")

class Message(Base):
    __tablename__ = "messages"
    
    id = Column(String, primary_key=True, default=generate_uuid)
    conversation_id = Column(String, ForeignKey("conversations.id"))
    role = Column(String) # system, user, assistant
    content = Column(Text)
    tool_calls = Column(JSON, nullable=True) # For logging what tools were tried
    timestamp = Column(DateTime, default=datetime.utcnow)
    
    conversation = relationship("Conversation", back_populates="messages")

class Fact(Base):
    """Extracted facts and preferences for long-term memory (Phase 5)."""
    __tablename__ = "facts"
    
    id = Column(String, primary_key=True, default=generate_uuid)
    key = Column(String, index=True) # e.g., "user_name"
    value = Column(String)
    category = Column(String, default="general") # preference, bio, schedule
    created_at = Column(DateTime, default=datetime.utcnow)


class SavedFact(Base):
    """Only explicitly approved facts. Text and embedding share a transaction."""
    __tablename__ = "saved_facts"
    __table_args__ = {"sqlite_autoincrement": True}

    id = Column(Integer, primary_key=True)
    scope = Column(String, index=True, nullable=False)
    text = Column(Text, nullable=False)
    vector = Column(JSON, nullable=False)
    source = Column(String, nullable=False)
    updated = Column(DateTime, nullable=False)


class ProjectState(Base):
    __tablename__ = "project_state"
    scope = Column(String, primary_key=True)
    details = Column(JSON, nullable=False)
    revision = Column(Integer, nullable=False)
    updated = Column(DateTime, nullable=False)


class RecallPolicy(Base):
    __tablename__ = "recall_policy"
    conversation_id = Column(String, primary_key=True)
    allowed = Column(Integer, nullable=False, default=0)
    expires = Column(DateTime, nullable=True)


class TurnUse(Base):
    __tablename__ = "turn_memory_use"
    message_id = Column(String, primary_key=True)
    pair = Column(String, index=True, nullable=False)
    facts = Column(JSON, nullable=False)
    hidden = Column(Integer, default=0, nullable=False)


class LearningPolicy(Base):
    __tablename__ = "learning_policy"
    id = Column(Integer, primary_key=True)
    paused = Column(Integer, nullable=False)


class FactDetails(Base):
    """Additive metadata for both legacy and new approved memories."""
    __tablename__ = "fact_details"
    fact_id = Column(Integer, ForeignKey("saved_facts.id"), primary_key=True)
    kind = Column(String, nullable=False)
    reference = Column(String, nullable=False)
    created = Column(DateTime, nullable=False)
    confirmed = Column(DateTime, nullable=False)
    expires = Column(DateTime)
    pinned = Column(Integer, default=0, nullable=False)
    corrections = Column(JSON, default=list, nullable=False)


class WithheldFact(Base):
    """Keep original records editable without feeding superseded names to the model."""
    __tablename__ = "withheld_profile_facts"
    fact_id = Column(Integer, primary_key=True)


class LocalProfile(Base):
    """One confirmed profile per isolated desktop database."""
    __tablename__ = "local_profile"
    id = Column(Integer, primary_key=True)
    preferences = Column(JSON, nullable=False)
    revision = Column(Integer, nullable=False)


class ContextBoundary(Base):
    """Exclude older chat context after a fact is edited or removed."""
    __tablename__ = "context_boundaries"
    scope = Column(String, primary_key=True)
    changed = Column(DateTime, nullable=False)
