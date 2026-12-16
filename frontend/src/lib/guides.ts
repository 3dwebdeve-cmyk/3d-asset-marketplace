/**
 * Buying guides: plain-language answers to what people search for before they buy a 3D model.
 * The app's guide pages and the Worker's first HTML both draw from this one list, so a crawler
 * and a visitor read the same words. Keep every statement true for any seller's model, not only
 * ours, and say nothing about a particular listing that the listing itself does not show.
 *
 * A new guide also needs its address in backend/config/sitemap.py (GUIDE_SLUGS); a test fails
 * until the two lists match.
 */

export interface GuideSection {
  heading: string
  paragraphs?: string[]
  /** Short points, shown as a bulleted list after the paragraphs. */
  list?: string[]
  /** Numbered steps, shown after the paragraphs. */
  steps?: string[]
}

export interface GuideLink {
  label: string
  path: string
}

export interface Guide {
  slug: string
  /** Page title without the brand suffix; at most 52 characters so it is never cut. */
  title: string
  /** The page's single h1. */
  h1: string
  /** Meta description, about 150 characters. */
  description: string
  /** Visible opening paragraph; answers the question first. */
  intro: string
  sections: GuideSection[]
  /** Pages worth visiting next: a category, the catalog, another guide. */
  related: GuideLink[]
  /** ISO dates. */
  published: string
  updated: string
}

export const GUIDES_PATH = '/guides'

export const GUIDES_SEO = {
  title: '3D Model Guides: Formats, Polygons & Textures',
  h1: '3D model guides',
  description:
    'Plain-language guides to 3D model file formats, polygon counts, PBR textures and Blender imports, for people who buy and use 3D assets.',
  intro:
    'Short, practical answers to the questions people ask before they buy a 3D model: which file format to pick, how many polygons are too many, what PBR textures are, and how to open a model in Blender.',
} as const

export const GUIDES: readonly Guide[] = [
  {
    slug: 'glb-vs-fbx-vs-obj',
    title: 'GLB vs FBX vs OBJ: Choosing a 3D Model Format',
    h1: 'GLB vs FBX vs OBJ: which 3D model format should you use?',
    description:
      'GLB, FBX and OBJ compared: what each file format stores, where it works best, and how to choose one for Blender, game engines, the web and AR.',
    intro:
      'Use GLB for the web, AR and quick previews, FBX when a model has to move between 3D software and game engines with its materials, rigging or animation, and OBJ when you only need plain geometry that almost every program can open. The details below help you decide.',
    sections: [
      {
        heading: 'GLB: one file for the web and real-time viewers',
        paragraphs: [
          'GLB is the binary form of glTF 2.0, an open standard maintained by the Khronos Group. A single .glb file holds the geometry, the materials and the textures together, so there is nothing to lose or relink when you move it.',
          'It stores physically based (PBR) materials in the metallic-roughness style, which is what web viewers such as three.js and model-viewer expect. Blender imports and exports it natively. Unity and Unreal Engine can read glTF through importer packages or plugins rather than out of the box.',
        ],
        list: [
          'Best for: product viewers on websites, AR, quick previews and sharing a finished model.',
          'Watch out for: it is a delivery format, so it is less convenient for heavy editing than a native scene file.',
        ],
      },
      {
        heading: 'FBX: the common exchange format for software and engines',
        paragraphs: [
          'FBX is a format owned by Autodesk. It carries meshes, materials, cameras, lights, skeletons and animation, and it is supported by Blender, Maya, 3ds Max, Unity and Unreal Engine, which is why it is so common for moving a model between programs.',
          'Its weak spot is materials. Each program interprets them a little differently, so textures sometimes need to be reconnected after import. Check that the textures arrived and that the normal map is set up as a normal map.',
        ],
        list: [
          'Best for: models with rigging or animation, and for moving assets between 3D software and game engines.',
          'Watch out for: material settings that do not transfer exactly, and texture files that may travel as separate files.',
        ],
      },
      {
        heading: 'OBJ: simple geometry that opens almost anywhere',
        paragraphs: [
          'OBJ is an old, plain-text format. It stores the shape of the model, its UV coordinates and its normals. Colors and textures come from a separate .mtl file next to it, and that file does not describe modern PBR materials well.',
          'It cannot store animation or a skeleton. That limit is also its strength: almost every 3D program and many converters can read it.',
        ],
        list: [
          'Best for: static objects, 3D printing preparation and moving a shape into a program that supports nothing else.',
          'Watch out for: keep the .mtl file and the texture images in the same folder as the .obj, or the model arrives gray.',
        ],
      },
      {
        heading: 'Native files: MAX and BLEND',
        paragraphs: [
          'A .max file is a 3ds Max scene and opens in 3ds Max, with newer files often unable to open in older versions. A .blend file is a Blender scene. Native files keep the most editing information, such as modifiers, material node setups and render settings, so they are the natural starting point if you work in that program.',
        ],
      },
      {
        heading: 'Which one should you pick?',
        list: [
          'Showing a model on a website or in AR: GLB.',
          'Animated or rigged model for a game engine: FBX.',
          'Editing in Blender: the .blend file if offered, otherwise GLB or FBX.',
          'Editing in 3ds Max: the .max file if offered, otherwise FBX.',
          'Plain shape for any program: OBJ.',
          'Apple devices use USDZ for AR Quick Look, so a GLB usually needs converting for that one use.',
        ],
        paragraphs: [
          'A model listing shows the formats it contains before you buy. When a listing offers several, the native file is the safest base for edits and GLB is the easiest to preview and share.',
        ],
      },
    ],
    related: [
      { label: 'Browse all 3D models', path: '/3d-models' },
      { label: 'How to import a 3D model into Blender', path: '/guides/import-3d-model-into-blender' },
      { label: 'PBR textures explained', path: '/guides/pbr-textures-explained' },
    ],
    published: '2026-12-14',
    updated: '2026-12-14',
  },
  {
    slug: 'low-poly-vs-high-poly-3d-models',
    title: 'Low Poly vs High Poly 3D Models Explained',
    h1: 'Low poly vs high poly 3D models: how many polygons do you need?',
    description:
      'What polygon, triangle and vertex counts mean, what "low poly" really is, and how to pick a model detailed enough for renders or light enough for real time.',
    intro:
      'There is no single number that makes a model low poly. What matters is where the model will be used: a still render can carry a very dense mesh, while a game, a phone or a web viewer needs a lighter one. Use the counts on a listing to match the model to your target.',
    sections: [
      {
        heading: 'Polygons, triangles and vertices',
        paragraphs: [
          'A polygon is one flat face of the mesh. Most models are built from quads (four sides) and triangles. Graphics hardware draws triangles, so a quad counts as two triangles when an engine reports the number.',
          'A vertex is a corner point shared by the faces around it. Vertex count and polygon count rise and fall together, but they are not the same number, which is why a listing may show both.',
          'Because programs count differently, compare a model against its own numbers and the same software, not against a figure from a different tool.',
        ],
      },
      {
        heading: 'What "low poly" means',
        paragraphs: [
          'The phrase has two meanings. In games it means a mesh that is light enough to run well in real time, usually with textures and a normal map carrying the fine detail. As a visual style it means a deliberately faceted, simple look, regardless of performance.',
          'Neither has an official limit. A background prop in a mobile game and the hero object in a console game sit at very different budgets, so judge by your platform and how close the camera gets.',
        ],
      },
      {
        heading: 'How to choose',
        list: [
          'Interior and product renders: higher counts and smooth surfaces are fine, because a still image is not drawn sixty times a second.',
          'Real-time engines, VR and AR: keep counts modest, especially for objects repeated many times in one scene.',
          'Web viewers and phones: lighter models load faster and run smoother, so prefer them for anything shown in a browser.',
          'Close-up hero objects: spend more detail where the camera looks, and less on things in the distance.',
        ],
      },
      {
        heading: 'Detail without extra polygons',
        paragraphs: [
          'A normal map fakes small surface detail such as stitching, grain or bevels without adding geometry. Level-of-detail (LOD) versions swap in simpler meshes at a distance. If a model is heavier than you need, a decimate or retopology step can reduce it, though a mesh built light from the start usually looks cleaner.',
          'When a listing gives polygon and vertex counts, they are part of the model details on its page. Look for them next to the file formats and the texture information.',
        ],
      },
    ],
    related: [
      { label: 'Browse all 3D models', path: '/3d-models' },
      { label: 'Furniture 3D models', path: '/3d-models/furniture' },
      { label: 'PBR textures explained', path: '/guides/pbr-textures-explained' },
    ],
    published: '2026-12-14',
    updated: '2026-12-14',
  },
  {
    slug: 'pbr-textures-explained',
    title: 'PBR Textures Explained for 3D Models',
    h1: 'PBR textures explained: the maps a 3D model uses',
    description:
      'What PBR means, what base color, normal, roughness, metallic and ambient occlusion maps do, and the settings that make a 3D model look right.',
    intro:
      'PBR, or physically based rendering, describes a surface with a few texture maps (color, roughness, metalness and so on) so it reacts to light realistically in any renderer or engine that supports it. Knowing what each map does helps you read a listing and set up a model correctly.',
    sections: [
      {
        heading: 'The maps you will meet',
        list: [
          'Base color (also called albedo or diffuse): the color of the surface, without lighting or shadows baked in.',
          'Normal: fakes small bumps and grooves so a light mesh looks detailed.',
          'Roughness: how blurry reflections are. White is rough and matte, black is smooth and glossy.',
          'Metallic: marks which parts are bare metal (white) and which are not (black). Most surfaces are one or the other.',
          'Ambient occlusion (AO): soft shading in crevices and corners.',
          'Height or displacement: real surface depth, used by some renderers.',
          'Emissive: parts that glow.',
        ],
      },
      {
        heading: 'Two workflows: metallic-roughness and specular-glossiness',
        paragraphs: [
          'Most current tools use metallic-roughness, which is also what glTF and GLB use. An older specular-glossiness workflow still exists. They are not interchangeable maps, so check which one a model was made for before you plug textures in.',
        ],
      },
      {
        heading: 'Settings that most often go wrong',
        steps: [
          'Color space: base color is an sRGB image. Normal, roughness, metallic and AO maps hold data, so set them to linear (Non-Color in Blender).',
          'Normal map direction: OpenGL style normal maps (Y up, used by Blender and Unity) and DirectX style (Y down, used by Unreal Engine) differ by an inverted green channel. If the lighting on bumps looks inside out, flip the green channel.',
          'Connect the maps: in Blender, link each image to the matching socket of a Principled BSDF, with the normal map going through a Normal Map node.',
          'Check scale and units before judging texture size, since a model scaled wrongly makes any texture look too coarse or too fine.',
        ],
      },
      {
        heading: 'Texture resolution',
        paragraphs: [
          'Resolution is the pixel size of each map, commonly 1K, 2K or 4K. Higher is sharper up close but uses more memory and loads slower, which matters most in games and web viewers. For a furniture piece seen across a room, 2K is often plenty. For a close-up hero shot, 4K can pay off.',
          'A listing that has PBR textures shows the texture type and the maps it includes in its model details.',
        ],
      },
    ],
    related: [
      { label: 'Browse all 3D models', path: '/3d-models' },
      { label: 'GLB vs FBX vs OBJ', path: '/guides/glb-vs-fbx-vs-obj' },
      { label: 'How to import a 3D model into Blender', path: '/guides/import-3d-model-into-blender' },
    ],
    published: '2026-12-14',
    updated: '2026-12-14',
  },
  {
    slug: 'import-3d-model-into-blender',
    title: 'How to Import a 3D Model into Blender',
    h1: 'How to import a 3D model into Blender (GLB, FBX and OBJ)',
    description:
      'Step-by-step: import GLB, FBX and OBJ models into Blender, fix missing textures, check the scale and set up materials so the model looks right.',
    intro:
      'In Blender choose File, then Import, then the format of your model: glTF 2.0 for GLB and GLTF files, FBX for .fbx and Wavefront for .obj. Pick the file and confirm. The steps below also cover the usual problems: missing textures and the wrong size.',
    sections: [
      {
        heading: 'Import the file',
        steps: [
          'Unzip the download first. Keep the model, the textures folder and any .mtl file together.',
          'In Blender, open File, then Import, and choose glTF 2.0 (.glb/.gltf), FBX (.fbx) or Wavefront (.obj).',
          'Select the file and press Import. A GLB brings its textures with it; FBX and OBJ look for texture files next to the model.',
          'If the model opened where you cannot see it, press Home in the 3D viewport, or View, then Frame All.',
        ],
        paragraphs: [
          'A .blend file needs no import. Use File, then Open, to load it as a scene, or File, then Append, to bring individual objects into your current scene.',
        ],
      },
      {
        heading: 'If the textures are missing',
        paragraphs: [
          'Switch the viewport to Material Preview to see textures. If objects stay pink or gray, Blender could not find the image files.',
        ],
        steps: [
          'Choose File, then External Data, then Find Missing Files, and select the textures folder.',
          'For OBJ, check that the .mtl file sits beside the .obj.',
          'For FBX, set Path Mode to Copy with the embed option when exporting, or keep the textures in the folder the file expects.',
          'In the Shading workspace, connect any missing images to a Principled BSDF: base color to Base Color, roughness to Roughness, and the normal map through a Normal Map node.',
        ],
      },
      {
        heading: 'Check size and orientation',
        paragraphs: [
          'Blender works in meters by default. Models made in another program may arrive far too large or small. Check the dimensions in the N panel, and set the scene units under Scene Properties before you rescale. Use Object, then Apply, then Scale after resizing so modifiers and physics behave.',
          'If a model lies on its side, rotate it and apply the rotation. Some programs use Y as the up axis, while Blender uses Z.',
        ],
      },
      {
        heading: 'Set up materials correctly',
        list: [
          'Base color images use the sRGB color space.',
          'Normal, roughness, metallic and AO images use Non-Color.',
          'A glTF import sets these up for you. Check FBX and OBJ imports by hand.',
        ],
        paragraphs: [
          'For more about each map, see the guide to PBR textures. To pick the right file in the first place, see the format comparison.',
        ],
      },
    ],
    related: [
      { label: 'PBR textures explained', path: '/guides/pbr-textures-explained' },
      { label: 'GLB vs FBX vs OBJ', path: '/guides/glb-vs-fbx-vs-obj' },
      { label: 'Browse all 3D models', path: '/3d-models' },
    ],
    published: '2026-12-14',
    updated: '2026-12-14',
  },
  {
    slug: '3d-furniture-models-for-interior-visualization',
    title: 'Choosing 3D Furniture Models for Visualization',
    h1: 'How to choose 3D furniture models for interior visualization',
    description:
      'What to check before you buy furniture 3D models for interior renders: real-world scale, mesh quality, textures, file formats and how they fit your render engine.',
    intro:
      'For interior visualization, look for correct real-world scale, clean geometry, usable textures and a file format your render software opens. Checking those four things on the listing before you buy saves most of the work of fixing a model afterwards.',
    sections: [
      {
        heading: '1. Real-world scale',
        paragraphs: [
          'A sofa that is half a meter too wide ruins the whole room. Good models are built at true size in a stated unit. Where a listing has a 3D preview, open it, compare the proportions with a known object such as a door or a table, and check the dimensions after import.',
        ],
      },
      {
        heading: '2. Mesh quality',
        list: [
          'Smooth curves without visible facets, because furniture is looked at from close up.',
          'Sensible detail on edges, such as small bevels that catch the light.',
          'Clean UV layout, so textures do not stretch or repeat unevenly.',
          'A polygon count you can afford: large scenes use dozens of pieces, so very heavy models add up quickly.',
        ],
      },
      {
        heading: '3. Materials and textures',
        paragraphs: [
          'Realistic fabric, wood and leather depend on PBR textures: base color, normal and roughness at least. Check which texture maps the listing includes and whether the model uses a standard PBR set. If you render in V-Ray, Corona or Cycles, confirm the materials come in a form you can use, or that you can rebuild them from the maps.',
        ],
      },
      {
        heading: '4. File formats and your software',
        paragraphs: [
          'Match the format to your render program. Use the native file for 3ds Max or Blender when one is offered, and FBX or GLB when moving into another tool or into a real-time viewer. The format guide explains the trade-offs.',
        ],
      },
      {
        heading: '5. License and how you will use it',
        paragraphs: [
          'Confirm the license covers your use, for example a client project or a commercial render. The license type is shown on each model page, and the full terms are on the license page.',
        ],
      },
      {
        heading: 'A quick checklist',
        list: [
          'Look at every render, and the 3D preview or 360° view where there is one, for flat or broken areas.',
          'Read the specifications: formats, polygons, textures and software.',
          'Confirm the license type before you buy.',
          'After download, check scale, then textures, then render a test frame.',
        ],
      },
    ],
    related: [
      { label: 'Furniture 3D models', path: '/3d-models/furniture' },
      { label: 'Interior 3D models', path: '/3d-models/interior-3d-models' },
      { label: 'License terms', path: '/license' },
      { label: 'GLB vs FBX vs OBJ', path: '/guides/glb-vs-fbx-vs-obj' },
    ],
    published: '2026-12-14',
    updated: '2026-12-14',
  },
]

export function getGuide(slug: string): Guide | undefined {
  return GUIDES.find((guide) => guide.slug === slug.toLowerCase())
}

export function guidePath(slug: string): string {
  return `${GUIDES_PATH}/${slug}`
}
