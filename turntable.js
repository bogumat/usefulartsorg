import {
  ACESFilmicToneMapping, Box3, CanvasTexture, DirectionalLight, GLTFLoader,
  Group, Mesh, MeshBasicMaterial, MeshoptDecoder, OrthographicCamera, PlaneGeometry,
  PMREMGenerator, RoomEnvironment, Scene, Vector3, WebGLRenderer,
} from './vendor/three.js';

// All gallery cards share one WebGL context and one lighting rig.
const renderer = new WebGLRenderer({ alpha: true, antialias: true });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
const room = new RoomEnvironment();
const pmrem = new PMREMGenerator(renderer);
const scene = new Scene();
scene.environment = pmrem.fromScene(room, 0.04).texture;
room.dispose();
pmrem.dispose();

const key = new DirectionalLight(0xfff2dd, 2);
key.position.set(-4, 6, 5);
const rim = new DirectionalLight(0xffdeb3, 3.2);
rim.position.set(3, 4, -4);
scene.add(key, rim);
const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function makeShadow() {
  const surface = document.createElement('canvas');
  surface.width = surface.height = 128;
  const ctx = surface.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(0, 0, 0, .75)');
  gradient.addColorStop(.55, 'rgba(0, 0, 0, .38)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new MeshBasicMaterial({
    map: new CanvasTexture(surface), transparent: true, depthWrite: false, toneMapped: false,
  });
}
const shadowMaterial = makeShadow();

export async function loadMachine(id) {
  const { scene: model } = await loader.loadAsync('./machines/' + id + '.glb' + new URL(import.meta.url).search);
  model.getObjectByName('RearHolder')?.removeFromParent(); // gallery shows the AMS configuration
  const bounds = new Box3().setFromObject(model, true);
  const size = bounds.getSize(new Vector3());
  const centre = bounds.getCenter(new Vector3());
  model.position.sub(centre);

  // Measure the swept radius once, so the framing stays fixed through a full turn.
  let radiusSq = 0;
  const point = new Vector3();
  model.updateMatrixWorld(true);
  model.traverse(child => {
    if (!child.isMesh) return;
    const vertices = child.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(child.matrixWorld);
      radiusSq = Math.max(radiusSq, point.x ** 2 + point.z ** 2);
    }
  });
  const diameter = 2 * Math.sqrt(radiusSq);
  const scale = 1 / Math.max(diameter, size.y);
  const pivot = new Group();
  const shadow = new Mesh(new PlaneGeometry(size.x * 1.28, size.z * 1.25), shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -size.y / 2;
  pivot.add(model, shadow);
  pivot.scale.setScalar(scale);

  return (canvas, azimuth, elevation) => {
    const density = Math.min(devicePixelRatio, 2);
    const w = Math.round(canvas.clientWidth * density);
    const h = Math.round(canvas.clientHeight * density);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    // Grow the shared buffer only when needed, even for unequal card sizes.
    const buffer = renderer.domElement;
    if (buffer.width < w || buffer.height < h) {
      renderer.setSize(Math.max(buffer.width, w), Math.max(buffer.height, h), false);
    }
    renderer.setViewport(0, 0, w, h);
    const tilt = elevation * Math.PI / 180;
    const vertical = size.y * Math.cos(tilt) + diameter * Math.sin(tilt);
    const height = Math.max(vertical, diameter * h / w) * scale * 1.12;
    camera.top = height / 2;
    camera.bottom = -camera.top;
    camera.right = camera.top * w / h;
    camera.left = -camera.right;
    camera.position.set(0, 3 * Math.sin(tilt), 3 * Math.cos(tilt));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    pivot.rotation.y = -azimuth * Math.PI / 180;
    scene.add(pivot);
    renderer.render(scene, camera);
    scene.remove(pivot);
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, w, h);
    context.drawImage(buffer, 0, buffer.height - h, w, h, 0, 0, w, h);
    canvas.classList.add('ready');
  };
}
