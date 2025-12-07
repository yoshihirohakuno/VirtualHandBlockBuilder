import './style.css';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { SceneManager } from './scene';
import { PhysicsWorld } from './physics';

import { HandTracker } from './hand';

import { InteractionManager } from './interaction';

const sceneManager = new SceneManager();
const physicsWorld = new PhysicsWorld();

const blocks: { mesh: THREE.Mesh, body: CANNON.Body }[] = [];

const interactionManager = new InteractionManager(sceneManager, physicsWorld, blocks);
const handTracker = new HandTracker();

// Video element for MediaPipe
const video = document.createElement('video');
video.style.display = 'none';
document.body.appendChild(video);

handTracker.start(video, (results) => {
  if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
    interactionManager.updateHand(results.multiHandLandmarks[0]);
  } else {
    interactionManager.updateHand([]);
  }
});

function createBlock() {
  const width = 1;
  const height = 1;
  const depth = 1;
  const x = (Math.random() - 0.5) * 5;
  const y = 5 + Math.random() * 5;
  const z = (Math.random() - 0.5) * 5;
  const color = Math.random() * 0xffffff;

  const mesh = sceneManager.createBlockMesh(width, height, depth, color);
  const body = physicsWorld.createBlockBody(width, height, depth, { x, y, z });

  blocks.push({ mesh, body });
}

// Create initial blocks
function reset() {
  // Remove existing blocks
  for (const block of blocks) {
    sceneManager.scene.remove(block.mesh);
    physicsWorld.world.removeBody(block.body);
  }
  blocks.length = 0;

  // Create new blocks
  for (let i = 0; i < 5; i++) {
    createBlock();
  }
}

reset();

// Reset button UI
const resetButton = document.createElement('button');
resetButton.innerText = 'Reset Blocks';
resetButton.style.position = 'absolute';
resetButton.style.top = '10px';
resetButton.style.left = '10px';
resetButton.style.zIndex = '100';
resetButton.style.padding = '10px 20px';
resetButton.style.fontSize = '16px';
resetButton.addEventListener('click', reset);
document.body.appendChild(resetButton);

function animate() {
  requestAnimationFrame(animate);

  physicsWorld.step();

  // Sync physics to visual
  for (const block of blocks) {
    block.mesh.position.copy(block.body.position as any);
    block.mesh.quaternion.copy(block.body.quaternion as any);
  }

  sceneManager.render();
}

animate();
