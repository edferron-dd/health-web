export interface SseMessage {
  event: string;
  data: string;
}

export async function* parseSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  let dataLines: string[] = [];

  const dispatch = (): SseMessage | null => {
    if (dataLines.length === 0 && event === '') return null;
    const message = { event: event || 'message', data: dataLines.join('\n') };
    event = '';
    dataLines = [];
    return message;
  };

  const handleLine = (line: string): SseMessage | null => {
    if (line === '') return dispatch();
    if (line.startsWith(':')) return null;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') dataLines.push(value);
    return null;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.search(/\r\n|\n|\r/);
      while (newline !== -1) {
        const line = buffer.slice(0, newline);
        const sep = buffer.startsWith('\r\n', newline) ? 2 : 1;
        buffer = buffer.slice(newline + sep);
        const message = handleLine(line);
        if (message) yield message;
        newline = buffer.search(/\r\n|\n|\r/);
      }
    }
    buffer += decoder.decode();
    if (buffer.length > 0) {
      const message = handleLine(buffer);
      if (message) yield message;
    }
    const trailing = dispatch();
    if (trailing) yield trailing;
  } finally {
    reader.releaseLock();
  }
}
