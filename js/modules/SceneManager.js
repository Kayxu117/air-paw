import * as THREE from 'three';
import { CatModel3D } from './CatModel3D.js';
import { CatAnimator3D } from './CatAnimator3D.js';
import { SCENE_3D } from '../config/assets.js';

/**
 * 场景模块：负责相机、灯光、渲染循环。
 * 采用轻微透视（视场角 28°）而不是正交，让 3D 模型有体积感，
 * 同时通过“可视高度固定”换算相机距离，保持原有构图比例不变。
 */
export class SceneManager {
  constructor(container, onFrame) {
    this.container = container;
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(SCENE_3D.fov, 1, .1, 200);
    this.camera.position.set(0, .15, 20);

    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia('(pointer:coarse)').matches ? 1.5 : 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // 卡通贴图模型用色调映射会被“压灰”（ACES 会明显降低饱和度和亮度），
    // 这里保持线性输出，让贴图颜色与原始图片一致。
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1;
    container.appendChild(this.renderer.domElement);

    this.setupLights();

    this.model = new CatModel3D(this.scene, this.renderer);
    this.animator = new CatAnimator3D(this.model);
    this.onFrame = onFrame;
    this.clock = new THREE.Clock();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setupLights() {
    // 暖色环境光贴合奶油色舞台，避免模型显得灰暗
    const ambient = new THREE.HemisphereLight(0xfff7ec, 0xdcCbb6, SCENE_3D.ambient);
    this.scene.add(ambient);

    const key = new THREE.DirectionalLight(0xfff2e2, SCENE_3D.keyLight);
    key.position.set(3.2, 6.5, 7);
    this.scene.add(key);

    // 侧后方轮廓光，让毛发边缘与原背景分开
    const rim = new THREE.DirectionalLight(0xffd8bd, SCENE_3D.rimLight);
    rim.position.set(-5, 2.4, -4.5);
    this.scene.add(rim);
  }

  resize() {
    const width = this.container.clientWidth, height = this.container.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    // 移动端竖屏时视野更高，保证整只猫完整可见
    const viewHeight = aspect < .8 ? SCENE_3D.viewHeightMobile : SCENE_3D.viewHeight;
    const distance = viewHeight / (2 * Math.tan(THREE.MathUtils.degToRad(SCENE_3D.fov / 2)));

    this.camera.aspect = aspect;
    this.camera.position.z = distance;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), .05);
    this.animator.update(dt);
    this.onFrame?.(dt);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.model.dispose();
    this.renderer.dispose();
  }
}
