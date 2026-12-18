import { handleMusicEntityRequest } from '../../server/ytMusicBackend';

export async function GET(request: Request): Promise<Response> {
  return handleMusicEntityRequest(new URL(request.url));
}
