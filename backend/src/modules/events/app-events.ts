import { EventEmitter } from 'node:events';

/**
 * In-process pub/sub that carries live updates from services to connected
 * admin consoles (see the /line-registration/stream SSE endpoint).
 */
export const appEvents = new EventEmitter();
appEvents.setMaxListeners(100);

export const LINE_REGISTRATION_CREATED = 'line-registration:created';
export const LINE_REGISTRATION_APPROVED = 'line-registration:approved';
export const LINE_REGISTRATION_REJECTED = 'line-registration:rejected';
export const LINE_REGISTRATION_REMOVED = 'line-registration:removed';
