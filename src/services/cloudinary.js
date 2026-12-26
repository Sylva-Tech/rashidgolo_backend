import { v2 as cloudinary } from 'cloudinary';

let configured = false;
export function getCloudinary() {
  if (!configured) {
    const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
    if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) throw new Error('Image storage is not configured. Set Cloudinary credentials in the backend environment.');
    cloudinary.config({ cloud_name: CLOUDINARY_CLOUD_NAME, api_key: CLOUDINARY_API_KEY, api_secret: CLOUDINARY_API_SECRET, secure: true });
    configured = true;
  }
  return cloudinary;
}

export function uploadImage(buffer, filename) {
  const client = getCloudinary();
  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream({ folder: 'rashid-golo', resource_type: 'image', format: 'webp', public_id: filename, overwrite: false }, (error, result) => error ? reject(error) : resolve(result));
    stream.end(buffer);
  });
}
