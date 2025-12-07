import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { SceneManager } from './scene';
import { PhysicsWorld } from './physics';

export class InteractionManager {
    sceneManager: SceneManager;
    physicsWorld: PhysicsWorld;
    raycaster: THREE.Raycaster;
    handMarker: THREE.Mesh;

    isPinching: boolean = false;
    pinchedBody: CANNON.Body | null = null;
    constraint: CANNON.PointToPointConstraint | null = null;

    handBody: CANNON.Body;

    // Visualization
    joints: THREE.Mesh[] = [];
    bones: THREE.Line[] = [];

    blocks: { mesh: THREE.Mesh, body: CANNON.Body }[];
    highlightedBlock: THREE.Mesh | null = null;
    originalColor: number | null = null;

    constructor(sceneManager: SceneManager, physicsWorld: PhysicsWorld, blocks: { mesh: THREE.Mesh, body: CANNON.Body }[]) {
        this.sceneManager = sceneManager;
        this.physicsWorld = physicsWorld;
        this.blocks = blocks;
        this.raycaster = new THREE.Raycaster();

        // Hand marker (Interaction Point)
        const geometry = new THREE.SphereGeometry(0.2, 16, 16);
        const material = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.5 });
        this.handMarker = new THREE.Mesh(geometry, material);
        this.sceneManager.scene.add(this.handMarker);

        // Hand physics body (Kinematic)
        this.handBody = new CANNON.Body({
            mass: 0, // Kinematic bodies have mass 0 but we move them manually
            type: CANNON.Body.KINEMATIC,
            position: new CANNON.Vec3(0, 0, 0),
        });
        this.handBody.addShape(new CANNON.Sphere(0.1));
        this.handBody.collisionFilterGroup = 0; // Don't collide with anything directly
        this.physicsWorld.world.addBody(this.handBody);

        // Initialize Hand Skeleton
        const jointGeometry = new THREE.SphereGeometry(0.08, 8, 8);
        const jointMaterial = new THREE.MeshBasicMaterial({ color: 0xcccccc });

        for (let i = 0; i < 21; i++) {
            const joint = new THREE.Mesh(jointGeometry, jointMaterial);
            this.sceneManager.scene.add(joint);
            this.joints.push(joint);
        }

        // Bones connections
        const connections = [
            [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
            [0, 5], [5, 6], [6, 7], [7, 8], // Index
            [0, 9], [9, 10], [10, 11], [11, 12], // Middle
            [0, 13], [13, 14], [14, 15], [15, 16], // Ring
            [0, 17], [17, 18], [18, 19], [19, 20], // Pinky
            [5, 9], [9, 13], [13, 17] // Palm
        ];

        const boneMaterial = new THREE.LineBasicMaterial({ color: 0xaaaaaa });

        for (const [start, end] of connections) {
            const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
            const line = new THREE.Line(geometry, boneMaterial);
            (line as any).userData = { startIdx: start, endIdx: end };
            this.sceneManager.scene.add(line);
            this.bones.push(line);
        }
    }

    updateHand(landmarks: any[]) {
        if (!landmarks || landmarks.length === 0) {
            this.handMarker.visible = false;
            this.joints.forEach(j => j.visible = false);
            this.bones.forEach(b => b.visible = false);
            return;
        }

        this.handMarker.visible = true;
        this.joints.forEach(j => j.visible = true);
        this.bones.forEach(b => b.visible = true);

        const indexTip = landmarks[8];
        const thumbTip = landmarks[4];

        // Calculate pinch
        const distance = Math.sqrt(
            Math.pow(indexTip.x - thumbTip.x, 2) +
            Math.pow(indexTip.y - thumbTip.y, 2)
        );

        const wasPinching = this.isPinching;
        this.isPinching = distance < 0.1; // Threshold

        // Visual feedback for marker
        (this.handMarker.material as THREE.MeshBasicMaterial).color.setHex(this.isPinching ? 0x00ff00 : 0xff0000);

        // Update Joints Positions
        // We project each landmark to the Z=0 plane
        // [NEW] Depth Control: Use hand scale (distance between wrist and middle finger tip) to estimate Z
        const wrist = landmarks[0];
        const middleTip = landmarks[12];
        const handSize = Math.sqrt(
            Math.pow(wrist.x - middleTip.x, 2) +
            Math.pow(wrist.y - middleTip.y, 2)
        );

        // Calibrate: Assume a "neutral" hand size corresponds to Z=0.
        // Larger hand (closer) -> Positive Z (towards camera)
        // Smaller hand (further) -> Negative Z (away from camera)
        // Adjust these values based on testing
        const baseSize = 0.3;
        const zOffset = (handSize - baseSize) * 15; // Sensitivity multiplier

        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -zOffset);

        for (let i = 0; i < landmarks.length; i++) {
            const lm = landmarks[i];
            const ndcX = lm.x * 2 - 1;
            const ndcY = -lm.y * 2 + 1;

            // Raycast for each point
            this.raycaster.setFromCamera(new THREE.Vector2(-ndcX, ndcY), this.sceneManager.camera);
            const target = new THREE.Vector3();
            this.raycaster.ray.intersectPlane(plane, target);

            if (target) {
                this.joints[i].position.copy(target);
            }
        }

        // Update Bones
        for (const bone of this.bones) {
            const startIdx = (bone as any).userData.startIdx;
            const endIdx = (bone as any).userData.endIdx;

            const positions = bone.geometry.attributes.position.array as Float32Array;
            const startPos = this.joints[startIdx].position;
            const endPos = this.joints[endIdx].position;

            positions[0] = startPos.x;
            positions[1] = startPos.y;
            positions[2] = startPos.z;
            positions[3] = endPos.x;
            positions[4] = endPos.y;
            positions[5] = endPos.z;

            bone.geometry.attributes.position.needsUpdate = true;
        }

        // Update Interaction Marker (Midpoint of thumb and index)
        const thumbPos = this.joints[4].position;
        const indexPos = this.joints[8].position;
        const midPoint = new THREE.Vector3().addVectors(thumbPos, indexPos).multiplyScalar(0.5);

        this.handMarker.position.copy(midPoint);
        this.updateGrab(midPoint);

        // [NEW] Highlight closest block
        this.highlightClosestBlock(midPoint);

        if (this.isPinching && !wasPinching) {
            this.tryGrab(midPoint);
        } else if (!this.isPinching && wasPinching) {
            this.release();
        }
    }

    highlightClosestBlock(position: THREE.Vector3) {
        if (this.isPinching) return; // Don't change highlight while holding

        let minDistance = Infinity;
        let closestBlock: { mesh: THREE.Mesh, body: CANNON.Body } | null = null;

        for (const block of this.blocks) {
            const distance = block.body.position.distanceTo(new CANNON.Vec3(position.x, position.y, position.z));
            if (distance < 2.0) {
                if (distance < minDistance) {
                    minDistance = distance;
                    closestBlock = block;
                }
            }
        }

        if (closestBlock) {
            if (this.highlightedBlock !== closestBlock.mesh) {
                // Restore previous
                if (this.highlightedBlock && this.originalColor !== null) {
                    (this.highlightedBlock.material as THREE.MeshStandardMaterial).color.setHex(this.originalColor);
                    (this.highlightedBlock.material as THREE.MeshStandardMaterial).emissive.setHex(0x000000);
                }

                // Highlight new
                this.highlightedBlock = closestBlock.mesh;
                this.originalColor = (this.highlightedBlock.material as THREE.MeshStandardMaterial).color.getHex();
                (this.highlightedBlock.material as THREE.MeshStandardMaterial).emissive.setHex(0x444444);
            }
        } else {
            // Clear highlight
            if (this.highlightedBlock && this.originalColor !== null) {
                (this.highlightedBlock.material as THREE.MeshStandardMaterial).color.setHex(this.originalColor);
                (this.highlightedBlock.material as THREE.MeshStandardMaterial).emissive.setHex(0x000000);
                this.highlightedBlock = null;
                this.originalColor = null;
            }
        }
    }

    tryGrab(position: THREE.Vector3) {
        // Find closest body
        let minDistance = Infinity;
        let closestBody: CANNON.Body | null = null;

        for (const body of this.physicsWorld.world.bodies) {
            if (body === this.handBody || body.mass === 0) continue;

            const distance = body.position.distanceTo(new CANNON.Vec3(position.x, position.y, position.z));
            if (distance < 2.0) { // [NEW] Increased grab range
                if (distance < minDistance) {
                    minDistance = distance;
                    closestBody = body;
                }
            }
        }

        if (closestBody) {
            this.pinchedBody = closestBody;

            // Create constraint
            // Connect handBody to pinchedBody
            // Pivot on handBody is (0,0,0) (center)
            // Pivot on pinchedBody is the local point where we grabbed it
            const localPivotBody = closestBody.pointToLocalFrame(new CANNON.Vec3(position.x, position.y, position.z));

            this.constraint = new CANNON.PointToPointConstraint(
                this.handBody,
                new CANNON.Vec3(0, 0, 0),
                closestBody,
                localPivotBody
            );

            this.physicsWorld.world.addConstraint(this.constraint);
        }
    }

    release() {
        if (this.constraint) {
            this.physicsWorld.world.removeConstraint(this.constraint);
            this.constraint = null;
            this.pinchedBody = null;
        }
    }

    updateGrab(position: THREE.Vector3) {
        this.handBody.position.set(position.x, position.y, position.z);
    }
}
