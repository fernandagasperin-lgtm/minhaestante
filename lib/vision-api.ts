/**
 * Integração com API de visão (OpenAI GPT-4o) para:
 * - recognizeBooksInShelfPhoto: identifica títulos de livros numa foto de estante
 * - extractTextFromPage: extrai trecho de texto de foto de página de livro
 *
 * A chave EXPO_PUBLIC_OPENAI_KEY deve estar no .env.
 * Em modo mock (EXPO_PUBLIC_MOCK_MODE=true) retorna dados fake.
 */

import { MOCK_MODE } from './supabase';

const OPENAI_KEY = process.env.EXPO_PUBLIC_OPENAI_KEY ?? '';

export interface RecognizedBook {
  title: string;
  author: string;
}

// ---------- Mock ----------

const MOCK_BOOKS: RecognizedBook[] = [
  { title: 'O Senhor dos Anéis', author: 'J.R.R. Tolkien' },
  { title: 'Cem Anos de Solidão', author: 'Gabriel García Márquez' },
  { title: 'Dom Casmurro', author: 'Machado de Assis' },
  { title: 'A Metamorfose', author: 'Franz Kafka' },
  { title: '1984', author: 'George Orwell' },
];

async function mockDelay(ms = 1800) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------- Real (GPT-4o Vision) ----------

async function callVision(base64Image: string, prompt: string): Promise<string> {
  if (!OPENAI_KEY) throw new Error('EXPO_PUBLIC_OPENAI_KEY não configurada. Adicione no .env.');

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_KEY}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64Image}`, detail: 'low' } },
            { type: 'text', text: prompt },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as any)?.error?.message ?? `OpenAI error ${response.status}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content ?? '';
}

// ---------- Exports ----------

export async function recognizeBooksInShelfPhoto(base64Image: string): Promise<RecognizedBook[]> {
  if (MOCK_MODE) {
    await mockDelay();
    return MOCK_BOOKS;
  }

  const text = await callVision(
    base64Image,
    `Look at this photo of a bookshelf. List every book title and author you can read on the spines or covers.
Return ONLY a JSON array in this exact format, no explanation:
[{"title": "...", "author": "..."}, ...]
If you cannot identify an author, use an empty string. Return at most 30 books.`
  );

  try {
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return [];
    return JSON.parse(match[0]) as RecognizedBook[];
  } catch {
    return [];
  }
}

export async function extractTextFromPage(base64Image: string): Promise<string> {
  if (MOCK_MODE) {
    await mockDelay(1200);
    return `"Era uma vez um tempo em que as palavras eram o único mapa que tínhamos para navegar o mundo. Ela dobrou a página com cuidado, como se o papel fosse um ser vivo capaz de sentir dor. Fora, a chuva desenhava rios nos vidros." — Trecho reconhecido pela câmera (modo demonstração).`;
  }

  const text = await callVision(
    base64Image,
    `This is a photo of a book page. Extract the visible text exactly as it appears. Return only the text content, nothing else. Preserve paragraph breaks. Maximum 500 words.`
  );

  return text.trim();
}
