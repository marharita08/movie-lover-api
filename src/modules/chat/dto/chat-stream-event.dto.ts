export enum ChatStreamEventType {
  USER_MESSAGE = 'user_message',
  THINKING = 'thinking',
  MEDIA = 'media',
  DELTA = 'delta',
  DONE = 'done',
  ERROR = 'error',
}

export interface ChatStreamEvent {
  type: ChatStreamEventType;
  data: object;
}
