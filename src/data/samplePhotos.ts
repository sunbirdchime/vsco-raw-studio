export interface SamplePhotoItem {
  id: string;
  label: string;
  url: string;
  fileName: string;
  format: string;
  camera: string;
  lens: string;
  iso: number;
  aperture: string;
  shutter: string;
  focalLength: string;
  recommendedPreset: string;
}

export const SAMPLE_PHOTOS: SamplePhotoItem[] = [
  {
    id: 'portrait',
    label: 'Portrait',
    url: '/samples/portrait.jpg',
    fileName: 'PORTRAIT_STUDIO.DNG',
    format: 'JPEG',
    camera: 'Leica Q3',
    lens: 'Summilux 28mm f/1.7',
    iso: 100,
    aperture: 'f/2.0',
    shutter: '1/500s',
    focalLength: '28mm',
    recommendedPreset: 'a6',
  },
  {
    id: 'coast',
    label: 'Coast',
    url: '/samples/coast.jpg',
    fileName: 'MALIBU_COAST.JPG',
    format: 'JPEG',
    camera: 'Fujifilm X100VI',
    lens: 'Fujinon 23mm f/2',
    iso: 160,
    aperture: 'f/4.0',
    shutter: '1/1250s',
    focalLength: '35mm',
    recommendedPreset: 'c1',
  },
  {
    id: 'street',
    label: 'Street',
    url: '/samples/street.jpg',
    fileName: 'TOKYO_DUSK.JPG',
    format: 'JPEG',
    camera: 'Sony A7IV',
    lens: 'FE 35mm f/1.4 GM',
    iso: 800,
    aperture: 'f/1.8',
    shutter: '1/125s',
    focalLength: '35mm',
    recommendedPreset: 'se3',
  },
  {
    id: 'valley',
    label: 'Yosemite',
    url: '/samples/valley.jpg',
    fileName: 'VALLEY_MIST.JPG',
    format: 'JPEG',
    camera: 'Hasselblad X2D',
    lens: 'XCD 55mm f/2.5V',
    iso: 64,
    aperture: 'f/5.6',
    shutter: '1/320s',
    focalLength: '43mm',
    recommendedPreset: 'kp4',
  },
];
