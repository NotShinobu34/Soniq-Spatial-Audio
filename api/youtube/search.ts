import { handleYouTubeSearchRequest } from '../../server/youtubeDataApiBackend';

export async function GET(request: Request): Promise<Response> {
  return handleYouTubeSearchRequest(new URL(request.url));
}
