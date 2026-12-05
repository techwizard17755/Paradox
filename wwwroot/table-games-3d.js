import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const squareSize = 1;
const pieceBaseY = 0.28;

function makeCanvasTexture(draw, width = 512, height = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function makeWoodTexture(base, grain, seed) {
  return makeCanvasTexture((context, width, height) => {
    context.fillStyle = base;
    context.fillRect(0, 0, width, height);
    const glow = context.createLinearGradient(0, 0, 0, height);
    glow.addColorStop(0, "rgba(255,235,195,.18)");
    glow.addColorStop(.48, "rgba(255,255,255,0)");
    glow.addColorStop(1, "rgba(26,12,8,.28)");
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
    let value = seed;
    const random = () => {
      value = (value * 1664525 + 1013904223) >>> 0;
      return value / 4294967296;
    };
    for (let index = 0; index < 130; index++) {
      const y = random() * height;
      context.beginPath();
      context.moveTo(0, y);
      context.bezierCurveTo(width * .32, y + random() * 18 - 9,
        width * .7, y + random() * 16 - 8, width, y + random() * 12 - 6);
      context.lineWidth = random() * 2.2 + .35;
      context.strokeStyle = grain.replace("ALPHA", (random() * .23 + .035).toFixed(3));
      context.stroke();
    }
    for (let index = 0; index < 16; index++) {
      const x = random() * width;
      const y = random() * height;
      context.beginPath();
      context.ellipse(x, y, random() * 15 + 3, random() * 4 + 1, 0, 0, Math.PI * 2);
      context.fillStyle = "rgba(36,18,11,.12)";
      context.fill();
      context.beginPath();
      context.ellipse(x, y, random() * 8 + 1, 1, 0, 0, Math.PI * 2);
      context.fillStyle = "rgba(255,224,174,.22)";
      context.fill();
    }
  }, 768, 384);
}

function makeFeltTexture() {
  return makeCanvasTexture((context, width, height) => {
    context.fillStyle = "#123235";
    context.fillRect(0, 0, width, height);
    for (let index = 0; index < 15000; index++) {
      const value = Math.random() * .12;
      context.fillStyle = `rgba(210,240,220,${value})`;
      context.fillRect(Math.random() * width, Math.random() * height, 1.2, 1.2);
    }
    context.strokeStyle = "rgba(212,177,106,.08)";
    context.lineWidth = 2;
    for (let y = 16; y < height; y += 38) {
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }
  }, 384, 384);
}

function createMaterial(color, roughness, metalness, extras = {}) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness,
    clearcoat: .48,
    clearcoatRoughness: .26,
    ...extras
  });
}

function addMesh(group, geometry, material, position, options = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.castShadow = options.castShadow !== false;
  mesh.receiveShadow = options.receiveShadow !== false;
  if (options.rotation)
    mesh.rotation.set(options.rotation[0], options.rotation[1], options.rotation[2]);
  group.add(mesh);
  return mesh;
}

function addCylinder(group, topRadius, bottomRadius, height, y, material, segments = 32) {
  return addMesh(group, new THREE.CylinderGeometry(topRadius, bottomRadius, height, segments),
    material, [0, y, 0]);
}

function addRing(group, radius, tube, y, material) {
  return addMesh(group, new THREE.TorusGeometry(radius, tube, 10, 36), material,
    [0, y, 0], { rotation: [Math.PI / 2, 0, 0] });
}

function makePiece(letter, materials) {
  const white = letter === letter.toUpperCase();
  const kind = letter.toLowerCase();
  const body = white ? materials.ivory : materials.obsidian;
  const detail = materials.gold;
  const group = new THREE.Group();

  addCylinder(group, .22, .31, .12, .07, body);
  addCylinder(group, .28, .3, .045, .15, detail);
  addCylinder(group, .2, .24, .12, .22, body);
  addRing(group, .25, .018, .125, detail);

  if (kind === "p") {
    addMesh(group, new THREE.LatheGeometry([
      new THREE.Vector2(.11, .26), new THREE.Vector2(.18, .32),
      new THREE.Vector2(.13, .39), new THREE.Vector2(.105, .52),
      new THREE.Vector2(.16, .6), new THREE.Vector2(.2, .66),
      new THREE.Vector2(.13, .7), new THREE.Vector2(0, .72)
    ], 32), body, [0, 0, 0]);
    addMesh(group, new THREE.SphereGeometry(.17, 28, 20), body, [0, .82, 0]);
    addRing(group, .14, .012, .68, detail);
  } else if (kind === "r") {
    addCylinder(group, .19, .23, .42, .47, body);
    addRing(group, .23, .017, .27, detail);
    addCylinder(group, .29, .24, .2, .78, body);
    addCylinder(group, .3, .29, .045, .89, detail);
    for (let index = 0; index < 8; index++) {
      const angle = index * Math.PI / 4;
      addMesh(group, new THREE.BoxGeometry(.105, .15, .12), body,
        [Math.cos(angle) * .22, .97, Math.sin(angle) * .22],
        { rotation: [0, -angle, 0] });
    }
  } else if (kind === "n") {
    const neck = addMesh(group, new THREE.CapsuleGeometry(.145, .34, 6, 12),
      body, [0, .53, -.015], { rotation: [0, 0, -.2] });
    neck.scale.set(1, 1.1, .9);
    addMesh(group, new THREE.ConeGeometry(.18, .34, 12), body,
      [0, .79, .035], { rotation: [0, 0, -.2] });
    addMesh(group, new THREE.ConeGeometry(.065, .18, 8), body,
      [-.1, .99, .015], { rotation: [0, 0, -.22] });
    addMesh(group, new THREE.ConeGeometry(.065, .18, 8), body,
      [.09, .99, .015], { rotation: [0, 0, -.22] });
    addMesh(group, new THREE.SphereGeometry(.025, 12, 8), detail, [.115, .82, .17]);
    addRing(group, .2, .016, .34, detail);
  } else if (kind === "b") {
    addMesh(group, new THREE.LatheGeometry([
      new THREE.Vector2(.12, .26), new THREE.Vector2(.2, .34),
      new THREE.Vector2(.14, .5), new THREE.Vector2(.12, .72),
      new THREE.Vector2(.2, .82), new THREE.Vector2(.16, .9),
      new THREE.Vector2(0, .96)
    ], 32), body, [0, 0, 0]);
    addMesh(group, new THREE.SphereGeometry(.13, 24, 16), detail, [0, .98, 0]);
    addMesh(group, new THREE.ConeGeometry(.11, .27, 16), body, [0, 1.13, 0]);
    addRing(group, .18, .014, .44, detail);
  } else if (kind === "q" || kind === "k") {
    addMesh(group, new THREE.LatheGeometry([
      new THREE.Vector2(.12, .26), new THREE.Vector2(.21, .35),
      new THREE.Vector2(.14, .5), new THREE.Vector2(.105, .7),
      new THREE.Vector2(.17, .81), new THREE.Vector2(.25, .88),
      new THREE.Vector2(.21, .94), new THREE.Vector2(.12, .98),
      new THREE.Vector2(0, 1)
    ], 36), body, [0, 0, 0]);
    addRing(group, .22, .017, .38, detail);
    addRing(group, .23, .018, .88, detail);
    addMesh(group, new THREE.SphereGeometry(.09, 20, 14), detail, [0, 1.04, 0]);
    if (kind === "q") {
      for (let index = 0; index < 7; index++) {
        const angle = index * Math.PI * 2 / 7;
        addMesh(group, new THREE.ConeGeometry(.055, .23, 8), detail,
          [Math.cos(angle) * .2, 1.12, Math.sin(angle) * .2]);
      }
    } else {
      addMesh(group, new THREE.CylinderGeometry(.035, .045, .34, 12), detail, [0, 1.22, 0]);
      addMesh(group, new THREE.BoxGeometry(.27, .065, .075), detail, [0, 1.28, 0]);
    }
  }

  group.traverse(object => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  return group;
}

function buildChessMaterials() {
  const wood = makeWoodTexture("#855737", "rgba(255,213,158,ALPHA)", 4271);
  const maple = makeWoodTexture("#d7ad72", "rgba(91,48,20,ALPHA)", 9713);
  const walnut = makeWoodTexture("#68442e", "rgba(255,216,169,ALPHA)", 3191);
  return {
    wood: createMaterial("#ffffff", .42, .08, { map: wood }),
    walnut: createMaterial("#ffffff", .32, .12, { map: walnut }),
    light: createMaterial("#ffffff", .34, .05, { map: maple }),
    dark: createMaterial("#ffffff", .29, .09, { map: wood }),
    ivory: createMaterial("#eee2c8", .22, .22, { clearcoat: .72, clearcoatRoughness: .2 }),
    obsidian: createMaterial("#1d2c3a", .2, .56, { clearcoat: .85, clearcoatRoughness: .16 }),
    gold: createMaterial("#c89d50", .23, .82, { color: "#e5bd70" }),
    floor: new THREE.MeshStandardMaterial({ color: "#111820", roughness: .92 })
  };
}

function addChessTable(scene, materials) {
  const board = new THREE.Group();
  const floor = addMesh(scene, new THREE.PlaneGeometry(200, 200), materials.floor,
    [0, -.52, 0], { rotation: [-Math.PI / 2, 0, 0], castShadow: false });
  floor.receiveShadow = true;

  addMesh(board, new THREE.BoxGeometry(10.6, .38, 10.6), materials.wood, [0, -.24, 0]);
  addMesh(board, new THREE.BoxGeometry(8.78, .28, 8.78), materials.walnut, [0, .08, 0]);
  const railMaterial = materials.gold;
  for (const z of [-4.38, 4.38])
    addMesh(board, new THREE.BoxGeometry(8.82, .045, .045), railMaterial, [0, .24, z]);
  for (const x of [-4.38, 4.38])
    addMesh(board, new THREE.BoxGeometry(.045, .045, 8.82), railMaterial, [x, .24, 0]);

  const squares = [];
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      const baseMaterial = (row + column) % 2 === 0 ? materials.light : materials.dark;
      const material = baseMaterial.clone();
      const mesh = addMesh(board, new THREE.BoxGeometry(.99, .08, .99), material,
        [(column - 3.5) * squareSize, .25, (row - 3.5) * squareSize]);
      mesh.userData.row = row;
      mesh.userData.column = column;
      squares.push(mesh);
    }
  }
  scene.add(board);
  return { board, squares };
}

function boardPosition(row, column) {
  return new THREE.Vector3((column - 3.5) * squareSize, pieceBaseY, (row - 3.5) * squareSize);
}

function squareCoordinates(square) {
  if (!square || square.length !== 2)
    return null;
  return { row: 8 - Number(square[1]), column: square.charCodeAt(0) - 97 };
}

function getMoveAnimation(previousSnapshot, snapshot, row, column, piece) {
  if (!previousSnapshot?.board || !snapshot.lastMove)
    return null;
  const [fromSquare, toSquare] = snapshot.lastMove.split("–");
  const from = squareCoordinates(fromSquare);
  const to = squareCoordinates(toSquare);
  if (!from || !to)
    return null;
  if (row === to.row && column === to.column &&
      previousSnapshot.board[from.row]?.[from.column]?.toLowerCase() === piece.toLowerCase())
    return boardPosition(from.row, from.column);

  const isCastle = from.row === to.row && from.column === 4 &&
    (to.column === 2 || to.column === 6) && piece.toLowerCase() === "k";
  if (isCastle && row === from.row && column === (to.column === 6 ? 5 : 3))
    return boardPosition(from.row, to.column === 6 ? 7 : 0);
  return null;
}

export function mountChessScene(host, snapshot, previousSnapshot, onSquareClick) {
  const context = createScene(host, [10.1, 9.4, 12.1], [0, .05, 0], 38, 8.5, 20);
  const materials = buildChessMaterials();
  const { board, squares } = addChessTable(context.scene, materials);
  if (snapshot.myColor === "Black")
    board.rotation.y = Math.PI;

  const pieceGroups = [];
  const boardState = snapshot.board || [];
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      const piece = boardState[row]?.[column] || ".";
      if (piece === ".")
        continue;
      const group = makePiece(piece, materials);
      const destination = boardPosition(row, column);
      const start = getMoveAnimation(previousSnapshot, snapshot, row, column, piece);
      group.position.copy(start || destination);
      group.userData.destination = destination;
      group.userData.startPosition = start;
      group.userData.moveElapsed = 0;
      board.add(group);
      pieceGroups.push(group);
    }
  }

  let selectedSquare = null;
  let cursorSquare = snapshot.myColor === "Black" ? "e7" : "e2";
  let isInteractive = snapshot.status === "Playing" && snapshot.isMyTurn;
  const setHighlights = () => {
    for (const square of squares) {
      const name = `${String.fromCharCode(97 + square.userData.column)}${8 - square.userData.row}`;
      const active = name === selectedSquare || name === cursorSquare;
      square.material.emissive.set(active ? "#956d2a" : "#000000");
      square.material.emissiveIntensity = active ? (name === selectedSquare ? .7 : .24) : 0;
    }
  };
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerStart = null;
  const onDown = event => {
    pointerStart = [event.clientX, event.clientY];
  };
  const onUp = event => {
    context.renderer.domElement.style.cursor = "grab";
    if (!isInteractive || !pointerStart ||
        Math.hypot(event.clientX - pointerStart[0], event.clientY - pointerStart[1]) > 5)
      return;
    pointerStart = null;
    const rect = context.renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, context.camera);
    const hit = raycaster.intersectObjects(squares, false)[0];
    if (!hit)
      return;
    const { row, column } = hit.object.userData;
    cursorSquare = `${String.fromCharCode(97 + column)}${8 - row}`;
    setHighlights();
    onSquareClick(cursorSquare, boardState[row]?.[column] || ".");
  };
  const onMove = event => {
    if (!isInteractive || !pointerStart)
      return;
    const rect = context.renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, context.camera);
    context.renderer.domElement.style.cursor =
      raycaster.intersectObjects(squares, false).length ? "pointer" : "grab";
  };
  const onKeyDown = event => {
    const square = squareCoordinates(cursorSquare) || { row: 7, column: 4 };
    const deltas = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0],
      ArrowLeft: [0, -1], ArrowRight: [0, 1]
    };
    if (deltas[event.key]) {
      event.preventDefault();
      square.row = Math.max(0, Math.min(7, square.row + deltas[event.key][0]));
      square.column = Math.max(0, Math.min(7, square.column + deltas[event.key][1]));
      cursorSquare = `${String.fromCharCode(97 + square.column)}${8 - square.row}`;
      setHighlights();
    } else if ((event.key === "Enter" || event.key === " ") && isInteractive) {
      event.preventDefault();
      onSquareClick(cursorSquare, boardState[square.row]?.[square.column] || ".");
    } else if (event.key === "Escape") {
      selectedSquare = null;
      setHighlights();
    }
  };
  context.renderer.domElement.addEventListener("pointerdown", onDown);
  context.renderer.domElement.addEventListener("pointerup", onUp);
  context.renderer.domElement.addEventListener("pointermove", onMove);
  context.renderer.domElement.addEventListener("keydown", onKeyDown);
  context.renderer.domElement.setAttribute("role", "application");
  context.renderer.domElement.setAttribute("aria-label", "Interactive 3D Chessboard. Use arrow keys to select squares and Enter to move.");
  context.renderer.domElement.tabIndex = 0;
  setHighlights();

  context.addFrame((delta, elapsed) => {
    for (const group of pieceGroups) {
      if (!group.userData.startPosition)
        continue;
      group.userData.moveElapsed += delta;
      const progress = Math.min(1, group.userData.moveElapsed / .62);
      const eased = 1 - Math.pow(1 - progress, 3);
      group.position.lerpVectors(group.userData.startPosition, group.userData.destination, eased);
      group.position.y += Math.sin(progress * Math.PI) * .48;
      if (progress === 1)
        group.userData.startPosition = null;
    }
    for (const group of pieceGroups)
      group.rotation.y += delta * .06;
    void elapsed;
  });

  return {
    selectSquare(square) {
      selectedSquare = square;
      setHighlights();
    },
    setInteractive(value) {
      isInteractive = value;
      context.renderer.domElement.style.cursor = value ? "grab" : "default";
    },
    dispose() {
      context.renderer.domElement.removeEventListener("pointerdown", onDown);
      context.renderer.domElement.removeEventListener("pointerup", onUp);
      context.renderer.domElement.removeEventListener("pointermove", onMove);
      context.renderer.domElement.removeEventListener("keydown", onKeyDown);
      context.dispose();
    }
  };
}

function makeGlyphTexture(glyph) {
  return makeCanvasTexture((context, width, height) => {
    context.clearRect(0, 0, width, height);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.shadowColor = "rgba(0,0,0,.42)";
    context.shadowBlur = 10;
    context.shadowOffsetY = 5;
    context.font = "700 170px 'Segoe UI Symbol', 'Noto Sans Hebrew', sans-serif";
    context.fillStyle = "#fff1bd";
    context.fillText(glyph, width / 2, height / 2 + 4);
  }, 256, 256);
}

function makeDreidel(materials) {
  const dreidel = new THREE.Group();
  const shell = createMaterial("#164b66", .22, .42, {
    color: "#1d7891",
    clearcoat: 1,
    clearcoatRoughness: .12
  });
  const gold = materials.gold;
  const body = addMesh(dreidel, new THREE.CylinderGeometry(.55, .46, .78, 4, 1),
    shell, [0, 0, 0], { rotation: [0, Math.PI / 4, 0] });
  body.material = shell;
  addMesh(dreidel, new THREE.CylinderGeometry(.56, .56, .035, 4),
    gold, [0, .39, 0], { rotation: [0, Math.PI / 4, 0] });
  addMesh(dreidel, new THREE.ConeGeometry(.35, .58, 4),
    gold, [0, -.62, 0], { rotation: [0, Math.PI / 4, 0] });
  addMesh(dreidel, new THREE.CylinderGeometry(.11, .15, .27, 20),
    gold, [0, .53, 0]);
  addMesh(dreidel, new THREE.SphereGeometry(.12, 20, 14),
    gold, [0, .69, 0]);

  const letters = ["נ", "ג", "ה", "ש"];
  const labels = [];
  for (let index = 0; index < letters.length; index++) {
    const angle = index * Math.PI / 2 + Math.PI / 4;
    const texture = makeGlyphTexture(letters[index]);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const label = addMesh(dreidel, new THREE.PlaneGeometry(.48, .48),
      material, [Math.sin(angle) * .49, 0, Math.cos(angle) * .49],
      { rotation: [0, angle, 0], castShadow: false, receiveShadow: false });
    labels.push(label);
  }

  dreidel.userData.labelMaterials = labels.map(label => label.material);
  return dreidel;
}

function buildDreidelScene(scene, snapshot) {
  const gold = createMaterial("#d6a64f", .22, .84, { color: "#e8c575" });
  const walnut = createMaterial("#ffffff", .3, .16, {
    map: makeWoodTexture("#583623", "rgba(255,220,171,ALPHA)", 47291)
  });
  const felt = createMaterial("#ffffff", .9, 0, { map: makeFeltTexture() });
  const table = new THREE.Group();
  addMesh(table, new THREE.CylinderGeometry(4.9, 4.9, .42, 96), walnut, [0, -.21, 0]);
  addMesh(table, new THREE.CylinderGeometry(4.68, 4.68, .1, 96),
    [walnut, felt, walnut], [0, .05, 0]);
  addMesh(table, new THREE.TorusGeometry(4.79, .065, 12, 96), gold,
    [0, .03, 0], { rotation: [Math.PI / 2, 0, 0] });
  addMesh(table, new THREE.TorusGeometry(3.75, .018, 8, 96), gold,
    [0, .11, 0], { rotation: [Math.PI / 2, 0, 0], castShadow: false });

  const bowl = new THREE.Group();
  const bowlMaterial = createMaterial("#c68d34", .2, .88, { color: "#d7a94f" });
  const bowlGeometry = new THREE.LatheGeometry([
    new THREE.Vector2(.05, 0), new THREE.Vector2(.43, 0),
    new THREE.Vector2(.58, .08), new THREE.Vector2(.66, .22),
    new THREE.Vector2(.64, .29), new THREE.Vector2(.57, .29),
    new THREE.Vector2(.53, .2), new THREE.Vector2(.42, .12),
    new THREE.Vector2(.05, .12)
  ], 48);
  addMesh(bowl, bowlGeometry, bowlMaterial, [0, .13, 0]);
  addMesh(bowl, new THREE.TorusGeometry(.63, .035, 10, 48), gold,
    [0, .42, 0], { rotation: [Math.PI / 2, 0, 0] });
  bowl.position.set(-1.75, .12, 0);
  table.add(bowl);

  const coinMaterial = createMaterial("#e7b848", .18, .92, { color: "#f0ca6d" });
  const coins = [];
  const amount = Math.min(Math.max(snapshot.pot || 0, 0), 30);
  for (let index = 0; index < amount; index++) {
    const layer = Math.floor(index / 7);
    const inLayer = index % 7;
    const angle = inLayer * Math.PI * 2 / Math.min(7, amount - layer * 7);
    const radius = layer === 0 ? .31 : .12;
    const coin = addMesh(bowl, new THREE.CylinderGeometry(.14, .14, .045, 32),
      coinMaterial, [
        Math.cos(angle) * radius,
        .18 + layer * .05,
        Math.sin(angle) * radius
      ], { rotation: [0, angle, 0] });
    coins.push(coin);
  }

  const dreidel = makeDreidel({ gold });
  dreidel.position.set(.9, 1.1, .05);
  const settledAngles = { Nun: 0, Gimel: Math.PI / 2, Hey: Math.PI, Shin: Math.PI * 1.5 };
  dreidel.rotation.y = settledAngles[snapshot.lastSpin] || Math.PI / 5;
  table.add(dreidel);

  const floor = addMesh(scene, new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: "#101421", roughness: .9 }),
    [0, -.48, 0], { rotation: [-Math.PI / 2, 0, 0], castShadow: false });
  floor.receiveShadow = true;
  scene.add(table);

  return { dreidel, coins };
}

export function mountDreidelScene(host, snapshot) {
  const context = createScene(host, [7.6, 7.8, 9.4], [0, .1, 0], 39, 7.2, 16);
  const { dreidel } = buildDreidelScene(context.scene, snapshot);
  const settledAngles = { Nun: 0, Gimel: Math.PI / 2, Hey: Math.PI, Shin: Math.PI * 1.5 };
  let spinElapsed = 0;
  let spinning = false;
  let startRotation = dreidel.rotation.y;

  context.addFrame(delta => {
    if (!spinning)
      return;
    spinElapsed += delta;
    const progress = Math.min(1, spinElapsed / 1.35);
    const ease = 1 - Math.pow(1 - progress, 3);
    dreidel.rotation.y = startRotation + ease * Math.PI * 10;
    const wobble = Math.sin(spinElapsed * 29) * (1 - ease);
    dreidel.rotation.x = wobble * .58;
    dreidel.rotation.z = Math.cos(spinElapsed * 23) * (1 - ease) * .38;
    dreidel.position.y = 1.1 + Math.abs(wobble) * .22;
    if (progress === 1) {
      spinning = false;
      dreidel.rotation.x = 0;
      dreidel.rotation.z = 0;
      dreidel.position.y = 1.1;
    }
  });

  return {
    spin() {
      startRotation = dreidel.rotation.y;
      spinElapsed = 0;
      spinning = true;
    },
    dispose() {
      context.dispose();
    }
  };
}

function createScene(host, cameraPosition, target, fov, minDistance, maxDistance) {
  host.replaceChildren();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.domElement.className = "table-3d-canvas";
  renderer.domElement.style.cursor = "grab";
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog("#101824", 20, 48);
  const camera = new THREE.PerspectiveCamera(fov, 1, .1, 80);
  camera.position.set(cameraPosition[0], cameraPosition[1], cameraPosition[2]);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(target[0], target[1], target[2]);
  controls.enableDamping = true;
  controls.dampingFactor = .075;
  controls.enablePan = false;
  controls.minDistance = minDistance;
  controls.maxDistance = maxDistance;
  controls.maxPolarAngle = Math.PI * .48;
  controls.minPolarAngle = Math.PI * .16;

  scene.add(new THREE.HemisphereLight(0xe4f0ff, 0x282022, 2.1));
  const keyLight = new THREE.DirectionalLight(0xffe6c1, 3.5);
  keyLight.position.set(-5.5, 10, 6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1536, 1536);
  keyLight.shadow.camera.left = -8;
  keyLight.shadow.camera.right = 8;
  keyLight.shadow.camera.top = 8;
  keyLight.shadow.camera.bottom = -8;
  keyLight.shadow.bias = -.00018;
  keyLight.shadow.normalBias = .018;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x9bc4ff, 1.3);
  fillLight.position.set(7, 5, -6);
  scene.add(fillLight);
  const warmLight = new THREE.PointLight(0xffbb66, 24, 18, 2);
  warmLight.position.set(-3, 5, 2);
  scene.add(warmLight);

  const frameCallbacks = [];
  let disposed = false;
  let lastTime = 0;
  let frameHandle = 0;
  const resize = () => {
    if (disposed)
      return;
    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  resize();
  const animate = time => {
    if (disposed)
      return;
    const delta = Math.min((time - lastTime) / 1000 || 0, .04);
    lastTime = time;
    controls.update();
    for (const callback of frameCallbacks)
      callback(delta, time / 1000);
    renderer.render(scene, camera);
    frameHandle = requestAnimationFrame(animate);
  };
  frameHandle = requestAnimationFrame(animate);

  return {
    scene,
    renderer,
    camera,
    controls,
    addFrame(callback) {
      frameCallbacks.push(callback);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameHandle);
      resizeObserver.disconnect();
      controls.dispose();
      const geometries = new Set();
      const materials = new Set();
      const textures = new Set();
      scene.traverse(object => {
        if (object.geometry)
          geometries.add(object.geometry);
        const list = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of list) {
          if (!material)
            continue;
          materials.add(material);
          for (const value of Object.values(material)) {
            if (value?.isTexture)
              textures.add(value);
          }
        }
      });
      for (const texture of textures)
        texture.dispose();
      for (const material of materials)
        material.dispose();
      for (const geometry of geometries)
        geometry.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      host.replaceChildren();
    }
  };
}
