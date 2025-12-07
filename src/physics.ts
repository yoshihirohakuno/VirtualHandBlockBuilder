import * as CANNON from 'cannon-es';

export class PhysicsWorld {
    world: CANNON.World;

    constructor() {
        this.world = new CANNON.World();
        this.world.gravity.set(0, -9.82, 0); // Earth gravity

        // Default material
        const defaultMaterial = new CANNON.Material('default');
        const defaultContactMaterial = new CANNON.ContactMaterial(defaultMaterial, defaultMaterial, {
            friction: 0.5,
            restitution: 0.2,
        });
        this.world.addContactMaterial(defaultContactMaterial);

        // Floor
        const floorShape = new CANNON.Plane();
        const floorBody = new CANNON.Body({
            mass: 0, // Static
            material: defaultMaterial,
        });
        floorBody.addShape(floorShape);
        floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
        this.world.addBody(floorBody);
    }

    step(timeStep: number = 1 / 60) {
        this.world.step(timeStep);
    }

    createBlockBody(width: number, height: number, depth: number, position: { x: number, y: number, z: number }): CANNON.Body {
        const shape = new CANNON.Box(new CANNON.Vec3(width / 2, height / 2, depth / 2));
        const body = new CANNON.Body({
            mass: 1,
            position: new CANNON.Vec3(position.x, position.y, position.z),
        });
        body.addShape(shape);
        this.world.addBody(body);
        return body;
    }
}
