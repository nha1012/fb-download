export type Platform = 'facebook' | 'tiktok' | 'instagram';

export type QualityLabel = 'Full HD' | 'HD' | 'SD' | 'Original' | 'Watermark' | 'MP3';

export interface VideoQuality {
  label: QualityLabel;
  resolution?: string;
  note?: string;
  sizeBytes?: number;
  url: string;
  audioUrl?: string;
  mimeType: string;
  ext?: 'mp4' | 'mp3' | 'jpg';
  hasAudio: boolean;
}

export interface MediaImage {
  url: string;
  width?: number;
  height?: number;
}

export interface MediaInfo {
  id?: string;
  platform: Platform;
  sourceUrl: string;
  resolvedUrl: string;
  title: string;
  author?: string;
  thumbnail?: string;
  durationSeconds?: number;
  qualities: VideoQuality[];
  images?: MediaImage[];
  extractorUsed: 'direct' | 'tikwm' | 'yt-dlp';
}

export type ReelInfo = MediaInfo;

export interface ExtractOptions {
  preferYtDlp?: boolean;
  cookie?: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 400, code = 'BAD_REQUEST') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}
