import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/three-addons/loaders/GLTFLoader.js';
import { SCENE_3D } from '../config/assets.js';

const loader = new GLTFLoader();

/**
 * ====================【模型加载模块】====================
 * 只负责“外观”：加载 GLB、归一化尺寸、落地对齐、导出动画片段。
 * 不包含任何动作选择逻辑，动作由 CatAnimator3D 负责，因此模型与动画互相独立：
 *   - 换一只猫：只换 GLB，动作片段名对得上就自动复用；
 *   - 换一套动作：只改 assets.js 里的 clip 映射，模型不动。
 *
 * 层级结构：
 *   root   —— 定位层（落地高度、朝向），由本模块控制
 *   pivot  —— 动画层（呼吸、挤压、抖动、缩放），由 CatAnimator3D 控制
 *   object —— GLTF 场景，已完成居中与缩放
 */
export class CatModel3D {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.root = new THREE.Group();
    this.pivot = new THREE.Group();
    this.root.add(this.pivot);
    scene.add(this.root);

    this.object = null;
    this.mixer = null;
    this.clips = [];
    this.entry = null;
    this.expression = 'neutral';
    this.loaded = false;
  }

  /** 加载并挂载一只猫；重复调用会先卸载上一只，避免内存堆积 */
  async setModel(entry) {
    if (!entry || entry.pending || !entry.src) throw new Error('该槽位还没有模型文件');
    const gltf = await loader.loadAsync(entry.src);
    this.clear();

    const object = gltf.scene;
    object.traverse(child => {
      if (!child.isMesh) return;
      // 蒙皮动画会改变顶点位置，关闭视锥剔除避免动画中途整只消失
      child.frustumCulled = false;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach(material => {
        if (!material) return;
        material.envMapIntensity = .6;
        // 贴图只有 256×256，且 UV 岛相互紧邻：开启 mipmap 时远处会把邻近的
        // 深色块（爪垫、花纹）采样进来，表现为脸上出现黑色污渍。
        // 关闭 mipmap 并拉满各向异性，贴图边缘会干净且不糊。
        if (material.map) {
          const map = material.map;
          map.colorSpace = THREE.SRGBColorSpace;
          map.generateMipmaps = false;
          map.minFilter = THREE.LinearFilter;
          map.magFilter = THREE.LinearFilter;
          const maxAniso = this.renderer?.capabilities?.getMaxAnisotropy?.() || 4;
          map.anisotropy = Math.min(8, maxAniso);
          map.needsUpdate = true;
        }
      });
    });

    // 归一化：按高度统一缩放，再把脚底对齐到 pivot 原点、水平居中。
    // 这样不同来源的模型切换时不会一大一小、一高一低。
    const targetHeight = entry.height || 5.4;
    const initial = new THREE.Box3().setFromObject(object);
    const size = initial.getSize(new THREE.Vector3());
    const scale = targetHeight / Math.max(.0001, size.y);
    object.scale.setScalar(scale);

    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    object.position.x -= center.x;
    object.position.z -= center.z;
    object.position.y -= box.min.y;

    this.pivot.add(object);
    // 手绘风描边：在模型外再包一层放大的背面，运行时生成，不写进 glTF
    if (entry.outline) this.addOutline(object);
    this.root.position.y = SCENE_3D.groundY + (entry.offsetY || 0);
    this.root.rotation.y = entry.rotationY || 0;

    this.object = object;
    this.entry = entry;
    this.clips = gltf.animations || [];
    this.mixer = new THREE.AnimationMixer(object);
    this.loaded = true;
    return { clips: this.clips, height: targetHeight };
  }

  /** 表情：当前模型无 morph target，先记录状态并通知外部刷新 UI。
   *  模型若带面部 morph / 表情贴图，在此按 expression 写入即可。 */
  setExpression(name) {
    this.expression = name;
  }

  /**
   * 写入某个 blend shape（morph target）的权重。
   * 返回是否真的找到并写入了该 morph：找不到时调用方自行降级。
   * 体型优先走 'Fat'，所以这里按名字遍历，避免每个 mesh 的索引顺序不同。
   */
  setMorph(name, value) {
    if (!this.object) return false;
    const target = String(name).toLowerCase();
    let applied = false;
    this.object.traverse(child => {
      if (!child.isMesh || !child.morphTargetDictionary || !child.morphTargetInfluences) return;
      const key = Object.keys(child.morphTargetDictionary)
        .find(item => item.toLowerCase() === target);
      if (key === undefined) return;
      child.morphTargetInfluences[child.morphTargetDictionary[key]] = value;
      applied = true;
    });
    return applied;
  }

  /**
   * 手绘描边（inverted hull）：每个 mesh 内部再套一份放大、翻转面、纯色的副本。
   * glTF 材质只有 doubleSided 开关，表达不了“只渲染背面”，所以描边必须运行时生成。
   * 权重 1.045：太细看不出线条，太粗会把眼睛和关节缝隙糊掉。
   */
  addOutline(object, weight = 1.045) {
    const material = new THREE.MeshBasicMaterial({ color: 0x4a3527, side: THREE.BackSide });
    object.traverse(child => {
      if (!child.isMesh || child.userData.isOutline) return;
      const outline = new THREE.Mesh(child.geometry, material);
      outline.userData.isOutline = true;
      outline.scale.setScalar(weight);
      outline.frustumCulled = false;
      outline.raycast = () => {};
      child.add(outline);
    });
    this.outlineMaterial = material;
  }

  /**
   * 按“当前动画姿势”把脚底对齐到地面。
   * 绑定姿势的包围盒与播放待机片段后的姿势并不一致（坐下时会下沉），
   * 若只用绑定姿势定位，猫会被舞台底部裁掉，因此播放首帧后再校正一次。
   */
  alignToGround(groundY = SCENE_3D.groundY) {
    if (!this.object) return;
    this.mixer?.update(.35);              // 让待机片段先进入姿势
    this.root.position.y = 0;
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.object, true); // precise：计入骨骼蒙皮
    if (!Number.isFinite(box.min.y)) return;
    this.root.position.y = groundY + (this.entry?.offsetY || 0) - box.min.y;
  }

  /** 生成九宫格缩略图：离屏渲染一帧，避免右侧按钮显示空白 */
  thumbnail(size = 256) {
    const renderer = this.renderer;
    if (!renderer || !this.object) return null;
    const target = new THREE.WebGLRenderTarget(size, size, { format: THREE.RGBAFormat });
    target.texture.colorSpace = THREE.SRGBColorSpace;

    // 个别旧模型的绑定姿势是短腿坐姿，直接拍摄会只拍到一个头。
    // 若配置指定 thumbClip，先把骨骼播放到该片段的一帧，拍完立即停止，
    // 不影响后续 animator.bind() 的正常待机播放。
    let thumbAction = null;
    const clipName = this.entry?.thumbClip;
    if (clipName && this.mixer) {
      const clip = this.clips.find(item => item.name.toLowerCase().includes(String(clipName).toLowerCase()));
      if (clip) {
        thumbAction = this.mixer.clipAction(clip);
        thumbAction.reset().play();
        this.mixer.update(.35);
      }
    }

    const camera = new THREE.PerspectiveCamera(SCENE_3D.fov, 1, .1, 200);
    const sphere = new THREE.Box3().setFromObject(this.object).getBoundingSphere(new THREE.Sphere());
    // 只缩短相机距离把封面放大，不改变骨骼姿势（pose() 会让蒙皮渲染失败）。
    const distance = sphere.radius * 0.85 / Math.sin(THREE.MathUtils.degToRad(SCENE_3D.fov / 2));
    camera.position.set(sphere.center.x, sphere.center.y + sphere.radius * .04, sphere.center.z + distance);
    camera.lookAt(sphere.center);

    const previousTarget = renderer.getRenderTarget();
    const previousColor = renderer.getClearColor(new THREE.Color());
    const previousAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(this.scene, camera);

    const buffer = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, buffer);
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousColor, previousAlpha);
    thumbAction?.stop();
    target.dispose();

    // WebGL 像素自下而上，画到 canvas 前需要翻转一次
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    const image = context.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const start = (size - 1 - y) * size * 4;
      image.data.set(buffer.subarray(start, start + size * 4), y * size * 4);
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  }

  clear() {
    if (!this.object) return;
    this.pivot.remove(this.object);
    this.object.traverse(child => {
      if (!child.isMesh) return;
      child.geometry?.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach(material => {
        if (!material) return;
        Object.values(material).forEach(value => { if (value?.isTexture) value.dispose(); });
        material.dispose();
      });
    });
    this.mixer?.stopAllAction();
    this.mixer = null;
    this.object = null;
    this.clips = [];
    this.loaded = false;
  }

  dispose() {
    this.clear();
    this.scene.remove(this.root);
  }
}
