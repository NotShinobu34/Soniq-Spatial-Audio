import { handleYouTubeConfigStatusRequest } from '../../server/youtubeDataApiBackend';

export async function GET(): Promise<Response> {
  return handleYouTubeConfigStatusRequest();
}
