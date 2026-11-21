// Bundled images resolve to an image source (Metro's asset id).
declare module '*.jpg' {
  const source: import('react-native').ImageSourcePropType;
  export default source;
}
declare module '*.png' {
  const source: import('react-native').ImageSourcePropType;
  export default source;
}
