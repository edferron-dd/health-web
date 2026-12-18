import { describe, expect, it } from 'vitest';
import { parseSse } from './sse';

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(chunks: string[]) {
  const out: { event: string; data: string }[] = [];
  for await (const message of parseSse(streamOf(chunks))) out.push(message);
  return out;
}

describe('parseSse', () => {
  it('parses events split across arbitrary chunk boundaries', async () => {
    const messages = await collect(['event: tok', 'en\ndata: {"text":"Hel', 'lo"}\n', '\nevent: done\ndata: {}\n\n']);
    expect(messages).toEqual([
      { event: 'token', data: '{"text":"Hello"}' },
      { event: 'done', data: '{}' },
    ]);
  });

  it('accepts CRLF line endings', async () => {
    const messages = await collect(['event: token\r\ndata: {"text":"a"}\r\n\r\n']);
    expect(messages).toEqual([{ event: 'token', data: '{"text":"a"}' }]);
  });

  it('joins multi-line data and ignores comment lines', async () => {
    const messages = await collect([': keep-alive\n', 'event: token\n', 'data: line one\n', 'data: line two\n\n']);
    expect(messages).toEqual([{ event: 'token', data: 'line one\nline two' }]);
  });

  it('defaults the event name to message', async () => {
    const messages = await collect(['data: hi\n\n']);
    expect(messages).toEqual([{ event: 'message', data: 'hi' }]);
  });
});
