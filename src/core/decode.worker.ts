// Web worker for decoding. Receives: { type: 'decode', handlerId, bytes, filename }
// Posts back: { type: 'progress', fraction, note } | { type: 'done', decoded } | { type: 'error', code, message }
// Cancel: main posts { type: 'abort' }
// Implemented in work package A3.
export {};
