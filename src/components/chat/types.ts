export interface ChatMessage {
  id: string;
  user: string;
  text: string;
  timestamp: string;
}

export interface ChatRoom {
  id: string;
  name: string;
  isOwner: boolean;
}
