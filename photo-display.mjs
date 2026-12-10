export function photoFileNames(photo) {
  if(!photo)return [];
  return [...photo.jpg,...photo.raw].map(path=>path.split(/[\\/]/).pop()||path);
}
