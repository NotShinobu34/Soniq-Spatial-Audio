import { handleMusicSuggestionsRequest } from '../../server/ytMusicBackend';

export async function GET(request: Request): Promise<Response> {
  return handleMusicSuggestionsRequest(new URL(request.url));
}
