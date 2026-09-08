// Type shim for expo-image-picker — install with: npx expo install expo-image-picker
declare module 'expo-image-picker' {
  export interface ImagePickerAsset {
    uri: string;
    base64?: string;
    width: number;
    height: number;
    type?: 'image' | 'video';
  }
  export interface ImagePickerResult {
    canceled: boolean;
    assets: ImagePickerAsset[];
  }
  export interface ImagePickerOptions {
    mediaTypes?: MediaTypeOptions;
    quality?: number;
    base64?: boolean;
    allowsEditing?: boolean;
  }
  export enum MediaTypeOptions {
    All = 'All',
    Videos = 'Videos',
    Images = 'Images',
  }
  export interface PermissionResponse {
    granted: boolean;
    status: string;
  }
  export function requestCameraPermissionsAsync(): Promise<PermissionResponse>;
  export function requestMediaLibraryPermissionsAsync(): Promise<PermissionResponse>;
  export function launchCameraAsync(options?: ImagePickerOptions): Promise<ImagePickerResult>;
  export function launchImageLibraryAsync(options?: ImagePickerOptions): Promise<ImagePickerResult>;
}
