// Set by the dracoDecoder Vite plugin (scripts/dracoDecoder.ts): the site's own copy of the Draco
// decoder, e.g. /draco/0.187.0/. Passed to useGLTF so a Draco-compressed GLB never makes it fetch
// the decoder from www.gstatic.com, which the Content Security Policy blocks.
declare const __DRACO_DECODER_PATH__: string

export const DRACO_DECODER_PATH: string = __DRACO_DECODER_PATH__
