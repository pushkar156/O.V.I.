import axios from 'axios';

export const apiOrigin = "http://localhost:" + (process.env.NEXT_PUBLIC_OVI_API_PORT || "8000");
const API_BASE = apiOrigin + "/api";
const WS_URL = `ws://localhost:8000/ws/dashboard`; // Direct to our WebSocket manager

export class OVIClient {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectDelay = 30000;
  private handlers: ((data: any) => void)[] = [];
  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];

  constructor() {
    if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_OVI_CHAT_TEST !== "1") this.connect();
  }

  // --- WebSocket Layer ---

  connect() {
    console.log("O.V.I. Link: Establishing connection...");
    this.ws = new WebSocket(WS_URL);

    this.ws.onopen = () => {
      console.log("O.V.I. Link: Online");
      this.reconnectAttempts = 0;
    };

    this.ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      this.handlers.forEach(handler => handler(data));
    };

    this.ws.onclose = () => {
      console.log("O.V.I. Link: Connection lost. Reconnecting...");
      const delay = Math.min(Math.pow(2, this.reconnectAttempts) * 1000, this.maxReconnectDelay);
      setTimeout(() => {
        this.reconnectAttempts++;
        this.connect();
      }, delay);
    };
  }

  onMessage(handler: (data: any) => void) {
    this.handlers.push(handler);
  }

  sendChatWS(message: string) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "chat", content: message }));
    }
  }

  // --- REST Layer ---

  async chat(message: string, conversationId?: string) {
    const res = await axios.post(`${API_BASE}/chat`, { message, conversation_id: conversationId });
    return res.data;
  }

  async getChatSessions() {
    const res = await axios.get(`${API_BASE}/chat/sessions`, { timeout: 10000 });
    return res.data;
  }

  async getChatHistory(conversationId: string) {
    const res = await axios.get(`${API_BASE}/chat/history/${conversationId}`, { timeout: 10000 });
    return res.data;
  }

  async updateChatTitle(conversationId: string, title: string) {
    const res = await axios.patch(`${API_BASE}/chat/sessions/${conversationId}`, { title });
    return res.data;
  }

  async deleteChatSession(conversationId: string) {
    const res = await axios.delete(`${API_BASE}/chat/sessions/${conversationId}`);
    return res.data;
  }

  async getHealth() {
    const res = await axios.get(`${apiOrigin}/health`);
    return res.data;
  }

  async getSystemStats() {
    const res = await axios.get(`${API_BASE}/system/stats`);
    return res.data;
  }

  async getDevices() {
    const res = await axios.get(`${API_BASE}/devices`);
    return res.data;
  }

  // --- Voice Layer ---

  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private animationFrameId: number | null = null;

  async startRecording(onVolume?: (volume: number) => void) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaRecorder = new MediaRecorder(stream);
      this.audioChunks = [];

      // Web Audio API Setup for Visualizer
      this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      const source = this.audioContext.createMediaStreamSource(stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);

      const bufferLength = this.analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const checkVolume = () => {
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(dataArray);

        // Calculate average volume
        let sum = 0;
        for (let i = 0; i < bufferLength; i++) {
          sum += dataArray[i];
        }
        const average = sum / bufferLength;
        const normalizedVolume = Math.min(100, Math.max(0, average));

        if (onVolume) onVolume(normalizedVolume);

        this.animationFrameId = requestAnimationFrame(checkVolume);
      };

      checkVolume();

      this.mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          this.audioChunks.push(event.data);
        }
      };

      // Start recording with a 100ms timeslice to ensure data is captured
      this.mediaRecorder.start(100);
      console.log("O.V.I. Ear: Active");
    } catch (err) {
      console.error("Audio access denied:", err);
    }
  }

  stopRecording(): Promise<Blob> {
    return new Promise((resolve) => {
      if (!this.mediaRecorder) return;

      if (this.animationFrameId) {
        cancelAnimationFrame(this.animationFrameId);
      }
      if (this.audioContext) {
        this.audioContext.close();
      }

      this.mediaRecorder.onstop = () => {
        // Use webm as it's the native format for Chrome/Electron
        const audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
        resolve(audioBlob);
        console.log("O.V.I. Ear: Stopped");
      };

      this.mediaRecorder.stop();
    });
  }

  playResponse(url: string) {
    const fullUrl = url.startsWith('http') ? url : `http://localhost:8000${url}`;
    const audio = new Audio(fullUrl);
    audio.play();
  }

  async sendVoiceCommand(audioBlob: Blob) {
    const formData = new FormData();
    formData.append('audio', audioBlob, 'command.webm');

    const res = await axios.post(`${API_BASE}/voice`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return res.data;
  }
}

// Export a singleton instance
export const oviClient = new OVIClient();
