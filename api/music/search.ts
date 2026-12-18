import { handleMusicSearchRequest } from '../../server/ytMusicBackend';

export async function GET(request: Request): Promise<Response> {
  return handleMusicSearchRequest(new URL(request.url));
}
