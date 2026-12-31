import { handleYouTubeEntityRequest } from '../../server/youtubeDataApiBackend';

export async function GET(request: Request): Promise<Response> {
  return handleYouTubeEntityRequest(new URL(request.url));
}
