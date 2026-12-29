const MINUTE_MS = 60_000;

export const GLOBAL_THROTTLE_LIMIT = { ttl: MINUTE_MS, limit: 100 };

export const AUTH_THROTTLE = { default: { ttl: MINUTE_MS, limit: 10 } };

export const OTP_SEND_THROTTLE = { default: { ttl: MINUTE_MS, limit: 5 } };

export const OTP_VERIFY_THROTTLE = { default: { ttl: MINUTE_MS, limit: 10 } };

export const CHAT_MESSAGE_THROTTLE = { default: { ttl: MINUTE_MS, limit: 10 } };
