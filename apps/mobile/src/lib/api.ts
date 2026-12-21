import axios from 'axios';

// Mobile PWA connects back to the Core Server
const API_BASE = "http://localhost:8000/api";

export const oviMobile = {
    async sendChat(message: string, conversationId?: string) {
        const res = await axios.post(`${API_BASE}/chat`, { message, conversation_id: conversationId });
        return res.data;
    },

    async getDevices() {
        const res = await axios.get(`${API_BASE}/devices`);
        return res.data;
    },

    async triggerAction(deviceName: string, action: string, args: any = {}) {
        // This would use a specific cross-device endpoint if we had one,
        // or just a chat command like "capture screenshot on device"
        return await this.sendChat(`Execute '${action}' on ${deviceName} with args: ${JSON.stringify(args)}`);
    }
};
