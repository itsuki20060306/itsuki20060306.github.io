// carM.html のゲーム処理を起動するクラス。初期段階では既存の更新処理を保ったままモジュール化しています.
class Game {
  start() {
// 3Dオブジェクトを配置する舞台です。
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9d9ef);
scene.fog = new THREE.Fog(0xb9d9ef, 12000, 150000);
// プレイヤーが見る視点。画角や描画距離もここで決めます。
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 1, 250000);
// WebGLで3Dを画面に描く装置を用意します。
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
let accidentConfirmed = false;
let accidentPending = false;
let accidentStartedAt = 0;
let goalReached = false;

// 空と地面からの環境光、および影を作る太陽光を追加します。
const ambientLight = new THREE.HemisphereLight(0xffffff, 0x64745a, 2);
scene.add(ambientLight);
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(-3000, 6000, 4000);
sun.castShadow = true;
scene.add(sun);

// デバッグ時だけ表示する10×10のタイル床です。
const debugTileCanvas = document.createElement('canvas');
debugTileCanvas.width = 100;
debugTileCanvas.height = 100;
const debugTileContext = debugTileCanvas.getContext('2d');
debugTileContext.fillStyle = '#c5c9cc';
debugTileContext.fillRect(0, 0, 100, 100);
debugTileContext.fillStyle = '#b8bdc1';
debugTileContext.fillRect(0, 0, 50, 50);
debugTileContext.fillRect(50, 50, 50, 50);
debugTileContext.strokeStyle = '#747b80';
debugTileContext.lineWidth = 2;
debugTileContext.strokeRect(1, 1, 98, 98);
const debugTileTexture = new THREE.CanvasTexture(debugTileCanvas);
debugTileTexture.wrapS = THREE.RepeatWrapping;
debugTileTexture.wrapT = THREE.RepeatWrapping;
debugTileTexture.repeat.set(20000, 20000);
const debugTiles = new THREE.Mesh(
  new THREE.PlaneGeometry(400000, 400000),
  new THREE.MeshBasicMaterial({ map: debugTileTexture, side: THREE.DoubleSide })
);
debugTiles.rotation.x = -Math.PI / 2;
debugTiles.position.y = -294;
debugTiles.visible = false;
scene.add(debugTiles);
let savedSceneVisibility = null;
const debugTrailGroup = new THREE.Group();
debugTrailGroup.visible = false;
scene.add(debugTrailGroup);
const trailTileGeometry = new THREE.PlaneGeometry(9, 9);
const trailTileMaterial = new THREE.MeshBasicMaterial({ color: 0xff3535, side: THREE.DoubleSide });
const trailTiles = new Map();
const trailPathSamples = [];
const trailTileSize = 10;
const occupancyCellSize = 100;
const occupiedRoadCells = new Set();
let occupiedRoadMinAlong = Infinity;
let occupiedRoadMaxAlong = -Infinity;
let lastOccupancySample = null;
let lastTrailPosition = null;
let trailResultSuccess = false;
function recordTrailSegment(fromX, fromZ, toX, toZ) {
  const distance = Math.max(Math.abs(toX - fromX), Math.abs(toZ - fromZ));
  const steps = Math.max(1, Math.ceil(distance / (trailTileSize / 2)));
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    const x = fromX + (toX - fromX) * t;
    const z = fromZ + (toZ - fromZ) * t;
    recordRoadOccupancy(x, z);
    const tileX = Math.floor(x / trailTileSize);
    const tileZ = Math.floor(z / trailTileSize);
    const key = `${tileX},${tileZ}`;
    if (!trailTiles.has(key)) {
      const tile = new THREE.Mesh(trailTileGeometry, trailTileMaterial);
      tile.rotation.x = -Math.PI / 2;
      tile.position.set((tileX + 0.5) * trailTileSize, -293.5, (tileZ + 0.5) * trailTileSize);
      debugTrailGroup.add(tile);
      trailTiles.set(key, tile);
    }
    trailPathSamples.push({ x, z, side: 0 });
  }
  lastTrailPosition = { x: toX, z: toZ };
}
function recordCurrentTrailPosition() {
  if (lastTrailPosition) {
    recordTrailSegment(lastTrailPosition.x, lastTrailPosition.z, car.position.x, car.position.z);
  } else {
    recordTrailSegment(car.position.x, car.position.z, car.position.x, car.position.z);
  }
}
function recordRoadOccupancy(centerX, centerZ) {
  const yaw = car.rotation.y;
  if (lastOccupancySample) {
    const distance = Math.hypot(centerX - lastOccupancySample.x, centerZ - lastOccupancySample.z);
    const yawChange = Math.atan2(Math.sin(yaw - lastOccupancySample.yaw), Math.cos(yaw - lastOccupancySample.yaw));
    if (distance < occupancyCellSize / 2 && Math.abs(yawChange) < 0.03) return;
  }
  lastOccupancySample = { x: centerX, z: centerZ, yaw };
  const halfWidth = 900 * car.scale.x / 2;
  const halfLength = 2000 * car.scale.z / 2;
  const cornerPositions = [[-halfWidth, -halfLength], [halfWidth, -halfLength], [halfWidth, halfLength], [-halfWidth, halfLength]].map(([sideX, sideZ]) => {
    const worldX = centerX + Math.cos(yaw) * sideX + Math.sin(yaw) * sideZ;
    const worldZ = centerZ - Math.sin(yaw) * sideX + Math.cos(yaw) * sideZ;
    return roadCoordinates(worldX, worldZ);
  });
  const minAlong = Math.max(-roadHalfLength, Math.min(...cornerPositions.map((point) => point.alongZ)));
  const maxAlong = Math.min(roadHalfLength, Math.max(...cornerPositions.map((point) => point.alongZ)));
  const minLateral = Math.max(-roadHalfWidth, Math.min(...cornerPositions.map((point) => point.lateral)));
  const maxLateral = Math.min(roadHalfWidth, Math.max(...cornerPositions.map((point) => point.lateral)));
  if (minAlong > maxAlong || minLateral > maxLateral) return;
  occupiedRoadMinAlong = Math.min(occupiedRoadMinAlong, minAlong);
  occupiedRoadMaxAlong = Math.max(occupiedRoadMaxAlong, maxAlong);
  const firstAlongCell = Math.floor(minAlong / occupancyCellSize);
  const lastAlongCell = Math.floor(maxAlong / occupancyCellSize);
  const firstLateralCell = Math.floor((minLateral + roadHalfWidth) / occupancyCellSize);
  const lastLateralCell = Math.floor((maxLateral + roadHalfWidth) / occupancyCellSize);
  for (let alongCell = firstAlongCell; alongCell <= lastAlongCell; alongCell++) {
    for (let lateralCell = firstLateralCell; lateralCell <= lastLateralCell; lateralCell++) {
      const pointAlong = (alongCell + 0.5) * occupancyCellSize;
      const pointLateral = -roadHalfWidth + (lateralCell + 0.5) * occupancyCellSize;
      if (Math.abs(pointLateral) > roadHalfWidth || Math.abs(pointAlong) > roadHalfLength) continue;
      let inside = false;
      for (let index = 0, previous = cornerPositions.length - 1; index < cornerPositions.length; previous = index++) {
        const currentPoint = cornerPositions[index];
        const previousPoint = cornerPositions[previous];
        const crosses = (currentPoint.lateral > pointLateral) !== (previousPoint.lateral > pointLateral)
          && pointAlong < ((previousPoint.alongZ - currentPoint.alongZ) * (pointLateral - currentPoint.lateral))
            / (previousPoint.lateral - currentPoint.lateral) + currentPoint.alongZ;
        if (crosses) inside = !inside;
      }
      if (inside) occupiedRoadCells.add(`${alongCell},${lateralCell}`);
    }
  }
}
function clearTrailTiles() {
  for (const tile of trailTiles.values()) debugTrailGroup.remove(tile);
  trailTiles.clear();
  occupiedRoadCells.clear();
  occupiedRoadMinAlong = Infinity;
  occupiedRoadMaxAlong = -Infinity;
  lastOccupancySample = null;
  trailPathSamples.length = 0;
  lastTrailPosition = null;
}
function drawTrailResultMap() {
  const canvas = document.getElementById('trailResultCanvas');
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * pixelRatio);
  canvas.height = Math.round(rect.height * pixelRatio);
  const context = canvas.getContext('2d');
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  const width = rect.width;
  const height = rect.height;
  context.fillStyle = '#edf1f3';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#d8dee2';
  context.lineWidth = 1;
  for (let x = 0; x <= width; x += 28) {
    context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke();
  }
  for (let y = 0; y <= height; y += 28) {
    context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke();
  }
  const roadArea = Math.max(occupancyCellSize, occupiedRoadMaxAlong - occupiedRoadMinAlong) * roadHalfWidth * 2;
  const occupiedArea = occupiedRoadCells.size * occupancyCellSize * occupancyCellSize;
  const occupancyRate = Number.isFinite(occupiedRoadMinAlong) ? Math.min(100, occupiedArea / roadArea * 100) : 0;
  document.getElementById('roadOccupancyRate').textContent = occupancyRate.toFixed(1);
  const roadLeft = [];
  const roadRight = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const includeBounds = (point) => {
    minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
    minZ = Math.min(minZ, point.z); maxZ = Math.max(maxZ, point.z);
  };
  for (let z = finishZ; z <= playerStartZ; z += 500) {
    const left = roadSidePoint(z, -roadHalfWidth);
    const right = roadSidePoint(z, roadHalfWidth);
    roadLeft.push(left); roadRight.push(right);
    includeBounds(left); includeBounds(right);
  }
  const padding = 34;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const mapWidth = Math.max(1, width - padding * 2);
  const mapHeight = Math.max(1, height - padding * 2);
  const project = (x, z) => ({
    x: padding + ((x - minX) / spanX) * mapWidth,
    y: padding + ((z - minZ) / spanZ) * mapHeight
  });
  const roadLeftPoints = roadLeft.map((point) => project(point.x, point.z));
  const roadRightPoints = roadRight.map((point) => project(point.x, point.z));
  const pathPoints = trailPathSamples.map((sample) => ({ ...project(sample.x, sample.z), side: sample.side }));
  const resultColor = trailResultSuccess ? '#18a957' : '#e43232';
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(roadLeftPoints[0].x, roadLeftPoints[0].y);
  for (let i = 1; i < roadLeftPoints.length; i++) context.lineTo(roadLeftPoints[i].x, roadLeftPoints[i].y);
  for (let i = roadRightPoints.length - 1; i >= 0; i--) context.lineTo(roadRightPoints[i].x, roadRightPoints[i].y);
  context.closePath();
  context.fillStyle = '#777f85';
  context.fill();
  context.strokeStyle = '#555d63';
  context.lineWidth = 2;
  context.stroke();
  const finishLeftPoint = roadSidePoint(finishZ, -roadHalfWidth);
  const finishRightPoint = roadSidePoint(finishZ, roadHalfWidth);
  const finishLeft = project(finishLeftPoint.x, finishLeftPoint.z);
  const finishRight = project(finishRightPoint.x, finishRightPoint.z);
  context.beginPath();
  context.moveTo(finishLeft.x, finishLeft.y);
  context.lineTo(finishRight.x, finishRight.y);
  context.strokeStyle = '#ffd43b';
  context.lineWidth = 5;
  context.stroke();
  context.fillStyle = '#f36b45';
  for (const key of occupiedRoadCells) {
    const [alongCell, lateralCell] = key.split(',').map(Number);
    const alongStart = alongCell * occupancyCellSize;
    const alongEnd = alongStart + occupancyCellSize;
    const lateralStart = -roadHalfWidth + lateralCell * occupancyCellSize;
    const lateralEnd = Math.min(roadHalfWidth, lateralStart + occupancyCellSize);
    const corners = [
      roadSidePoint(alongStart, lateralStart), roadSidePoint(alongEnd, lateralStart),
      roadSidePoint(alongEnd, lateralEnd), roadSidePoint(alongStart, lateralEnd)
    ].map((point) => project(point.x, point.z));
    context.beginPath();
    context.moveTo(corners[0].x, corners[0].y);
    for (let index = 1; index < corners.length; index++) context.lineTo(corners[index].x, corners[index].y);
    context.closePath();
    context.fill();
  }
  if (pathPoints.length) {
    for (const [point, fill, label] of [[pathPoints[0], '#34495e', 'S'], [pathPoints[pathPoints.length - 1], resultColor, 'E']]) {
      context.beginPath();
      context.arc(point.x, point.y, 11, 0, Math.PI * 2);
      context.fillStyle = fill;
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = '#fff';
      context.stroke();
      context.fillStyle = '#fff';
      context.font = 'bold 11px sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(label, point.x, point.y + 0.5);
    }
  }
}
function drawSpeedChart() {
  const canvas = document.getElementById('speedChartCanvas');
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * pixelRatio);
  canvas.height = Math.round(rect.height * pixelRatio);
  const context = canvas.getContext('2d');
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  const width = rect.width;
  const height = rect.height;
  context.fillStyle = '#f7f8fa';
  context.fillRect(0, 0, width, height);
  const left = 48, right = 16, top = 12, bottom = 28;
  const chartWidth = Math.max(1, width - left - right);
  const chartHeight = Math.max(1, height - top - bottom);
  const lastSample = speedHistory[speedHistory.length - 1] || { time: 0, speed: 0 };
  const maxTime = Math.max(1, lastSample.time);
  const maxSpeed = Math.max(20, Math.ceil(Math.max(...speedHistory.map((sample) => sample.speed), 0) / 20) * 20);
  context.font = '11px sans-serif';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const y = top + chartHeight * (1 - tick / 4);
    const value = maxSpeed * tick / 4;
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(width - right, y);
    context.strokeStyle = '#d7dde2';
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = '#53616b';
    context.fillText(value.toFixed(0), left - 7, y);
  }
  context.textAlign = 'center';
  context.textBaseline = 'top';
  for (let tick = 0; tick <= 2; tick++) {
    const x = left + chartWidth * tick / 2;
    const value = maxTime * tick / 2;
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x, top + chartHeight);
    context.strokeStyle = '#e2e6e9';
    context.stroke();
    context.fillStyle = '#53616b';
    context.fillText(`${value.toFixed(1)}秒`, x, top + chartHeight + 5);
  }
  if (!speedHistory.length) return;
  const pointFor = (sample) => ({
    x: left + (sample.time / maxTime) * chartWidth,
    y: top + chartHeight * (1 - sample.speed / maxSpeed)
  });
  const points = speedHistory.map(pointFor);
  context.beginPath();
  context.moveTo(points[0].x, top + chartHeight);
  context.lineTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index++) context.lineTo(points[index].x, points[index].y);
  context.lineTo(points[points.length - 1].x, top + chartHeight);
  context.closePath();
  const fill = context.createLinearGradient(0, top, 0, top + chartHeight);
  fill.addColorStop(0, '#2f9de766');
  fill.addColorStop(1, '#2f9de708');
  context.fillStyle = fill;
  context.fill();
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index++) context.lineTo(points[index].x, points[index].y);
  context.strokeStyle = '#147fc0';
  context.lineWidth = 3;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.stroke();
}
function showTileTrailResult(success) {
  trailResultSuccess = success;
  trailTileMaterial.color.setHex(success ? 0x20d768 : 0xff3434);
  debugTiles.visible = false;
  debugTrailGroup.visible = false;
  document.getElementById('debugModeToggle').disabled = true;
  const overlay = document.getElementById('trailResultOverlay');
  overlay.hidden = false;
  overlay.scrollTop = 0;
  requestAnimationFrame(() => {
    drawTrailResultMap();
    drawSpeedChart();
  });
}
function restoreTileTrailResultView() {
  document.getElementById('trailResultOverlay').hidden = true;
  const debugEnabled = document.getElementById('debugModeToggle').getAttribute('aria-pressed') === 'true';
  debugTiles.visible = debugEnabled;
  debugTrailGroup.visible = debugEnabled;
  document.getElementById('debugModeToggle').disabled = false;
}

// 道路の中心線を左右に振り、山あいを抜けるカーブを作ります。
const roadHalfWidth = 2500;
const roadHalfLength = 100000;
const playerStartZ = 50000;
const finishZ = -roadHalfLength + 7000;
const roadSurfaceY = -293;
const roadCurveAmplitude = 8000;
const roadCurveFrequency = 0.0001;
const roadCurveOrigin = 22000;
const road = new Road({
  THREE,
  roadHalfWidth,
  roadHalfLength,
  roadSurfaceY,
  roadCurveAmplitude,
  roadCurveFrequency,
  roadCurveOrigin
});
const roadCenterX = (z) => road.centerX(z);
const roadSlopeX = (z) => road.slopeX(z);
const roadYaw = (z) => road.yaw(z);
const roadForwardYaw = (z) => road.forwardYaw(z);
const roadSidePoint = (z, lateralOffset, heightAboveRoad = 0) => road.sidePoint(z, lateralOffset, heightAboveRoad);
const roadCoordinates = (x, z) => road.coordinates(x, z);
// 走行コースの1/4・3/4地点、山側に退避スペースを設けます。
const turnoutSide = -1;
const turnoutStations = [0.25, 0.75].map((fraction) => playerStartZ + (finishZ - playerStartZ) * fraction);
const turnoutLongitudinalRadius = 8000;
const turnoutLateralRadius = 3400;
const turnoutGuardrailClearance = 348; // レール中心の張り出し300とパイプ半径48
function isInsideTurnout(alongZ, lateral, longitudinalMargin = 0, lateralMargin = 0) {
  return turnoutStations.some((station) => {
    const longitudinalRatio = (alongZ - station) / (turnoutLongitudinalRadius + longitudinalMargin);
    const turnoutWidth = turnoutLateralRadius * Math.sqrt(Math.max(0, 1 - longitudinalRatio * longitudinalRatio));
    const sideDistance = turnoutSide * lateral;
    return sideDistance >= roadHalfWidth - lateralMargin
      && sideDistance <= roadHalfWidth + turnoutWidth + lateralMargin;
  });
}
// 退避路の外周レール判定は道路側へ余白を広げず、車体中心が道路端を越えた後だけ有効にします。
function isInsideTurnoutOuterGuardrail(alongZ, lateral, lateralMargin = 0) {
  const sideDistance = turnoutSide * lateral;
  return turnoutStations.some((station) => {
    // 本線レールを切っている退避路の開口部内だけ、車体幅分を内側へ広げます。
    // 開口部の外まで判定を延ばさないことで、本線レールを退避路扱いしません。
    if (Math.abs(alongZ - station) > turnoutLongitudinalRadius + 1000) return false;
    const longitudinalRatio = (alongZ - station) / turnoutLongitudinalRadius;
    const turnoutWidth = turnoutLateralRadius * Math.sqrt(Math.max(0, 1 - longitudinalRatio * longitudinalRatio));
    return sideDistance >= roadHalfWidth - lateralMargin
      && sideDistance <= roadHalfWidth + turnoutWidth + lateralMargin;
  });
}
function turnoutCarveFactor(alongZ, lateral) {
  let carve = 0;
  for (const station of turnoutStations) {
    const longitudinalRatio = (alongZ - station) / turnoutLongitudinalRadius;
    const lateralRatio = (turnoutSide * lateral - roadHalfWidth) / turnoutLateralRadius;
    const radius = Math.sqrt(longitudinalRatio * longitudinalRatio + lateralRatio * lateralRatio);
    let localCarve = 0;
    if (radius <= 1.55) localCarve = 1;
    else if (radius < 1.95) {
      const t = (radius - 1.55) / 0.4;
      localCarve = 1 - t * t * (3 - 2 * t);
    }
    carve = Math.max(carve, localCarve);
  }
  return carve;
}
function isOnDrivingSurface(x, z) {
  const position = roadCoordinates(x, z);
  return Math.abs(position.alongZ) <= roadHalfLength
    && (Math.abs(position.lateral) <= roadHalfWidth || isInsideTurnout(position.alongZ, position.lateral));
}
// 山と崖を道路の両側に沿う、途切れのない地形として作ります。
const mountainMaterial = new THREE.MeshStandardMaterial({ color: 0x626963, roughness: 1, side: THREE.DoubleSide });
const cliffMaterial = new THREE.MeshStandardMaterial({ color: 0x77736b, roughness: 1, side: THREE.DoubleSide });
function addRoadsideTerrain(side, width, lateralSegments, material, heightAt) {
  const longitudinalSegments = 400;
  const rowSize = lateralSegments + 1;
  const positions = [];
  const indices = [];
  for (let row = 0; row <= longitudinalSegments; row++) {
    const z = -roadHalfLength + (roadHalfLength * 2 * row) / longitudinalSegments;
    for (let column = 0; column <= lateralSegments; column++) {
      const distance = width * column / lateralSegments;
      const point = roadSidePoint(z, side * (roadHalfWidth + distance), heightAt(distance, z));
      positions.push(point.x, point.y, point.z);
      if (row < longitudinalSegments && column < lateralSegments) {
        const a = row * rowSize + column;
        const b = a + rowSize;
        const c = a + 1;
        const d = b + 1;
        indices.push(a, b, c, c, b, d);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.addAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const terrain = new THREE.Mesh(geometry, material);
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  scene.add(terrain);
}
addRoadsideTerrain(-1, 34000, 34, mountainMaterial, (distance, z) => {
  const ridge = 8200 + 1300 * Math.sin(z * 0.000055) + 650 * Math.sin(z * 0.00013 + 1.7);
  const mountainHeight = ridge * (1 - Math.exp(-distance / 7200));
  const mountainLateral = -(roadHalfWidth + distance);
  return mountainHeight * (1 - turnoutCarveFactor(z, mountainLateral));
});
addRoadsideTerrain(1, 15000, 60, cliffMaterial, (distance, z) => {
  const cliffDepth = 14000 + 900 * Math.sin(z * 0.000045 + 0.8) + 450 * Math.sin(z * 0.00011);
  const t = Math.min(1, distance / 1200);
  const steepDrop = t * t * (3 - 2 * t);
  return -cliffDepth * steepDrop;
});
// カーブに沿う道路面を帯状の三角形で作ります。
const asphalt = new THREE.MeshStandardMaterial({ color: 0x34383d, roughness: 0.95, side: THREE.DoubleSide });
const roadVertices = [];
const roadIndices = [];
const roadSteps = 400;
for (let index = 0; index <= roadSteps; index++) {
  const z = -roadHalfLength + (roadHalfLength * 2 * index) / roadSteps;
  const left = roadSidePoint(z, -roadHalfWidth);
  const right = roadSidePoint(z, roadHalfWidth);
  roadVertices.push(left.x, left.y, left.z, right.x, right.y, right.z);
  if (index > 0) {
    const previousLeft = (index - 1) * 2;
    const previousRight = previousLeft + 1;
    const currentLeft = index * 2;
    const currentRight = currentLeft + 1;
    roadIndices.push(previousLeft, currentLeft, previousRight, previousRight, currentLeft, currentRight);
  }
}
const roadGeometry = new THREE.BufferGeometry();
roadGeometry.addAttribute('position', new THREE.Float32BufferAttribute(roadVertices, 3));
roadGeometry.setIndex(roadIndices);
roadGeometry.computeVertexNormals();
const mountainRoad = new THREE.Mesh(roadGeometry, asphalt);
mountainRoad.receiveShadow = true;
scene.add(mountainRoad);

// 道路の左側に、対向車とすれ違うための楕円形の退避スペースを作ります。
const turnoutPavement = new THREE.MeshStandardMaterial({ color: 0x3b4045, roughness: 0.92, side: THREE.DoubleSide });
const turnoutEdgeMaterial = new THREE.LineBasicMaterial({ color: 0xc5c8c4 });
function addEllipticalTurnout(centerZ) {
  const segments = 96;
  const positions = [];
  const indices = [];
  const edgePositions = [];
  for (let index = 0; index <= segments; index++) {
    const ratio = -1 + (2 * index) / segments;
    const z = centerZ + ratio * turnoutLongitudinalRadius;
    const turnoutWidth = turnoutLateralRadius * Math.sqrt(Math.max(0, 1 - ratio * ratio));
    const roadEdge = roadSidePoint(z, turnoutSide * roadHalfWidth, 4);
    const outerEdge = roadSidePoint(z, turnoutSide * (roadHalfWidth + turnoutWidth), 4);
    positions.push(roadEdge.x, roadEdge.y, roadEdge.z, outerEdge.x, outerEdge.y, outerEdge.z);
    edgePositions.push(outerEdge.x, outerEdge.y + 3, outerEdge.z);
    if (index < segments) {
      const near = index * 2;
      const far = near + 1;
      const nextNear = near + 2;
      const nextFar = near + 3;
      indices.push(near, far, nextNear, far, nextFar, nextNear);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.addAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const pavement = new THREE.Mesh(geometry, turnoutPavement);
  pavement.receiveShadow = true;
  pavement.castShadow = false;
  scene.add(pavement);
  const edgeGeometry = new THREE.BufferGeometry();
  edgeGeometry.addAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
  const edge = new THREE.Line(edgeGeometry, turnoutEdgeMaterial);
  scene.add(edge);
}
turnoutStations.forEach(addEllipticalTurnout);

// ガードレールと当たり判定をカーブに沿わせます。
const guardrailMeshes = [];
let guardrailsVisible = true;
const guardrailBeamMaterial = new THREE.MeshStandardMaterial({ color: 0x9aa2a8, metalness: 0.75, roughness: 0.35 });
const guardrailPostMaterial = new THREE.MeshStandardMaterial({ color: 0x535b61, metalness: 0.45, roughness: 0.55 });
function addGuardrailTube(points) {
  const curve = new THREE.CatmullRomCurve3(points);
  const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, points.length * 2, 48, 8, false), guardrailBeamMaterial);
  rail.castShadow = false;
  rail.receiveShadow = false;
  scene.add(rail);
  guardrailMeshes.push(rail);
}
for (const side of [-1, 1]) {
  const offset = side * (roadHalfWidth + 120);
  let lowerRail = [];
  let upperRail = [];
  const isTurnoutOpening = (z) => side === turnoutSide
    && turnoutStations.some((station) => Math.abs(z - station) <= turnoutLongitudinalRadius + 1000);
  const flushRailSections = () => {
    if (lowerRail.length > 1) addGuardrailTube(lowerRail);
    if (upperRail.length > 1) addGuardrailTube(upperRail);
    lowerRail = [];
    upperRail = [];
  };
  for (let z = -roadHalfLength; z <= roadHalfLength; z += 1000) {
    if (isTurnoutOpening(z)) {
      flushRailSections();
      continue;
    }
    lowerRail.push(roadSidePoint(z, offset, 180));
    upperRail.push(roadSidePoint(z, offset, 360));
  }
  flushRailSections();
  const postGeometry = new THREE.BoxGeometry(90, 600, 90);
  for (let z = -98000; z <= 98000; z += 4000) {
    if (isTurnoutOpening(z)) continue;
    const post = new THREE.Mesh(postGeometry, guardrailPostMaterial);
    post.position.copy(roadSidePoint(z, offset, 200));
    post.rotation.y = roadYaw(z);
    post.castShadow = false;
    scene.add(post);
    guardrailMeshes.push(post);
  }
}
// 退避路の外側にもガードレールを沿わせ、入口と路面を塞がないようにします。
function addTurnoutGuardrail(centerZ) {
  const sampleCount = 32;
  const lower = [];
  const upper = [];
  const postGeometry = new THREE.BoxGeometry(90, 600, 90);
  for (let index = 0; index <= sampleCount; index++) {
    const along = -turnoutLongitudinalRadius + (2 * turnoutLongitudinalRadius * index) / sampleCount;
    const ratio = along / turnoutLongitudinalRadius;
    const turnoutWidth = turnoutLateralRadius * Math.sqrt(Math.max(0, 1 - ratio * ratio));
    const outerLateral = turnoutSide * (roadHalfWidth + turnoutWidth + 300);
    lower.push(roadSidePoint(centerZ + along, outerLateral, 230));
    upper.push(roadSidePoint(centerZ + along, outerLateral, 460));
    if (index % 4 === 0 && index < sampleCount) {
      const post = new THREE.Mesh(postGeometry, guardrailPostMaterial);
      post.position.copy(roadSidePoint(centerZ + along, outerLateral, 300));
      post.rotation.y = roadYaw(centerZ + along);
      post.castShadow = false;
      scene.add(post);
      guardrailMeshes.push(post);
    }
  }
  addGuardrailTube(lower);
  addGuardrailTube(upper);
  for (const end of [-1, 1]) {
    const endpointZ = centerZ + end * turnoutLongitudinalRadius;
    const connectorZ = centerZ + end * (turnoutLongitudinalRadius + 1000);
    const startLateral = turnoutSide * (roadHalfWidth + 300);
    const roadEdgeLateral = turnoutSide * (roadHalfWidth + 120);
    addGuardrailTube([
      roadSidePoint(endpointZ, startLateral, 180),
      roadSidePoint((endpointZ + connectorZ) / 2, (startLateral + roadEdgeLateral) / 2, 180),
      roadSidePoint(connectorZ, roadEdgeLateral, 180)
    ]);
    addGuardrailTube([
      roadSidePoint(endpointZ, startLateral, 360),
      roadSidePoint((endpointZ + connectorZ) / 2, (startLateral + roadEdgeLateral) / 2, 360),
      roadSidePoint(connectorZ, roadEdgeLateral, 360)
    ]);
  }
}
turnoutStations.forEach(addTurnoutGuardrail);
for (const endZ of [-roadHalfLength, roadHalfLength]) {
  const yaw = roadYaw(endZ);
  for (const height of [180, 360]) {
    const endRail = new THREE.Mesh(new THREE.BoxGeometry(roadHalfWidth * 2, 70, 90), guardrailBeamMaterial);
    endRail.position.set(roadCenterX(endZ), roadSurfaceY + height, endZ);
    endRail.rotation.y = yaw;
    scene.add(endRail);
    guardrailMeshes.push(endRail);
  }
  const postGeometry = new THREE.BoxGeometry(90, 600, 90);
  for (let offset = -2800; offset <= 2800; offset += 1400) {
    const post = new THREE.Mesh(postGeometry, guardrailPostMaterial);
    post.position.copy(roadSidePoint(endZ, offset, 200));
    post.rotation.y = yaw;
    scene.add(post);
    guardrailMeshes.push(post);
  }
}

// 道路の奥にゴールテープとアーチを設置します。
const finishGold = new THREE.MeshStandardMaterial({ color: 0xffc928, metalness: 0.55, roughness: 0.3, emissive: 0x6b3d00 });
const finishWhite = new THREE.MeshStandardMaterial({ color: 0xfff4ce, roughness: 0.45 });
const finishPostGeometry = new THREE.BoxGeometry(180, 2600, 180);
for (const side of [-1, 1]) {
  const post = new THREE.Mesh(finishPostGeometry, finishGold);
  post.position.copy(roadSidePoint(finishZ, side * (roadHalfWidth + 250), 1300));
  post.rotation.y = roadYaw(finishZ);
  scene.add(post);
}
for (let lateral = -roadHalfWidth; lateral < roadHalfWidth; lateral += 500) {
  const tape = new THREE.Mesh(new THREE.BoxGeometry(510, 180, 90), Math.floor((lateral + roadHalfWidth) / 500) % 2 === 0 ? finishWhite : finishGold);
  tape.position.copy(roadSidePoint(finishZ, lateral + 250, 1900));
  tape.rotation.y = roadYaw(finishZ);
  scene.add(tape);
}
const finishStripe = new THREE.Mesh(new THREE.BoxGeometry(roadHalfWidth * 2, 18, 220), finishGold);
finishStripe.position.copy(roadSidePoint(finishZ, 0, 8));
finishStripe.rotation.y = roadYaw(finishZ);
scene.add(finishStripe);

// 操作する車
// プレイヤーが操作する車を複数の部品で組み立てる親グループです。
const car = new THREE.Group();
scene.add(car);
// 車体中央付近に重心を置き、傾斜時はこの点を軸に車体を回します。
const centerOfGravityLocal = new THREE.Vector3(0, 120, 0);
car.position.copy(roadSidePoint(playerStartZ, -roadHalfWidth * 0.5));
car.position.y = 234;
car.scale.setScalar(1.7);
// Nマークが車の前に来るよう、車体とマークを一緒に180度回転します。
car.rotation.y = roadForwardYaw(playerStartZ);
recordCurrentTrailPosition();
// 操作車は山道のスタート地点に配置します。
// 車体、屋根、タイヤを作成し、親グループにまとめます。
const bodyShape = new THREE.Shape();
bodyShape.moveTo(-300, -1000);
bodyShape.quadraticCurveTo(-450, -1000, -450, -850);
bodyShape.lineTo(-450, -820);
bodyShape.quadraticCurveTo(-300, -820, -300, -620);
bodyShape.quadraticCurveTo(-300, -420, -450, -420);
bodyShape.lineTo(-450, 430);
bodyShape.quadraticCurveTo(-300, 430, -300, 650);
bodyShape.quadraticCurveTo(-300, 870, -450, 870);
bodyShape.lineTo(-450, 850);
bodyShape.quadraticCurveTo(-450, 1000, -300, 1000);
bodyShape.lineTo(300, 1000);
bodyShape.quadraticCurveTo(450, 1000, 450, 850);
bodyShape.lineTo(450, 870);
bodyShape.quadraticCurveTo(300, 870, 300, 650);
bodyShape.quadraticCurveTo(300, 430, 450, 430);
bodyShape.lineTo(450, -420);
bodyShape.quadraticCurveTo(300, -420, 300, -620);
bodyShape.quadraticCurveTo(300, -820, 450, -820);
bodyShape.lineTo(450, -850);
bodyShape.quadraticCurveTo(450, -1000, 300, -1000);
bodyShape.closePath();
const bodyGeometry = new THREE.ExtrudeGeometry(bodyShape, { depth: 180, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 18, bevelThickness: 20, curveSegments: 10 });
bodyGeometry.rotateX(Math.PI / 2);
bodyGeometry.translate(0, 90, 0);
const body = new THREE.Mesh(bodyGeometry, new THREE.MeshStandardMaterial({ color: 0xe74732, roughness: 0.55 }));
body.position.y = -20;
body.castShadow = true;
body.receiveShadow = true;
car.add(body);
// 前照灯と後部ランプを車体に取り付けます。前照灯はボタンで照射します。
const headlightBulbs = [];
const headlightSpots = [];
for (const x of [-300, 300]) {
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(180, 100, 28), new THREE.MeshStandardMaterial({ color: 0xfff1b0, emissive: 0x000000 }));
  bulb.position.set(x, 75, 1008);
  car.add(bulb);
  headlightBulbs.push(bulb);
  const target = new THREE.Object3D();
  target.position.set(x, 40, 6500);
  car.add(target);
  const spot = new THREE.SpotLight(0xfff1c2, 0, 9000, Math.PI / 7, 0.35, 1.2);
  spot.position.set(x, 65, 990);
  spot.target = target;
  car.add(spot);
  headlightSpots.push(spot);
}
const rearLamps = [];
for (const x of [-300, 300]) {
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(180, 110, 30), new THREE.MeshStandardMaterial({ color: 0x4d0808, emissive: 0x000000 }));
  lamp.position.set(x, 75, -1008);
  car.add(lamp);
  rearLamps.push(lamp);
}
const signalLamps = { left: [], right: [] };
for (const x of [-390, 390]) {
  const side = x < 0 ? 'right' : 'left';
  for (const z of [-1005, 1005]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(95, 90, 32), new THREE.MeshStandardMaterial({ color: 0x5a3200, emissive: 0x000000 }));
    lamp.position.set(x, 95, z);
    car.add(lamp);
    signalLamps[side].push(lamp);
  }
}

// 車体上部と窓枠は一人称でも車内から見える外装として扱い、表示ボタンで切り替えます。

// 室内の主要パーツは車体グループに固定します。
const cabinGlass = new THREE.MeshStandardMaterial({ color: 0x8fc8dc, roughness: 0.15, metalness: 0.15, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
const upperBodyMeshes = [];
const windshield = new THREE.Mesh(new THREE.PlaneGeometry(690, 300), cabinGlass);
windshield.position.set(0, 535, 420); car.add(windshield); upperBodyMeshes.push(windshield);
const cockpitMeshes = [];
const upperBodyMaterial = new THREE.MeshStandardMaterial({ color: 0xe74732, roughness: 0.58, metalness: 0.05 });
const addRoundedExteriorPart = (width, height, length, radius, position) => {
  const shape = new THREE.Shape();
  const halfWidth = width / 2, halfHeight = height / 2;
  shape.moveTo(-halfWidth + radius, -halfHeight);
  shape.lineTo(halfWidth - radius, -halfHeight); shape.quadraticCurveTo(halfWidth, -halfHeight, halfWidth, -halfHeight + radius);
  shape.lineTo(halfWidth, halfHeight - radius); shape.quadraticCurveTo(halfWidth, halfHeight, halfWidth - radius, halfHeight);
  shape.lineTo(-halfWidth + radius, halfHeight); shape.quadraticCurveTo(-halfWidth, halfHeight, -halfWidth, halfHeight - radius);
  shape.lineTo(-halfWidth, -halfHeight + radius); shape.quadraticCurveTo(-halfWidth, -halfHeight, -halfWidth + radius, -halfHeight);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: Math.min(radius / 3, 18), bevelThickness: Math.min(radius / 3, 18), curveSegments: 8 });
  geometry.translate(0, 0, -length / 2);
  const mesh = new THREE.Mesh(geometry, upperBodyMaterial);
  mesh.position.set(...position); mesh.castShadow = true; mesh.receiveShadow = true; car.add(mesh); upperBodyMeshes.push(mesh);
  return mesh;
};
addRoundedExteriorPart(820, 135, 650, 50, [0, 205, 650]);
addRoundedExteriorPart(800, 125, 360, 48, [0, 200, -790]);
addRoundedExteriorPart(690, 60, 570, 28, [0, 735, -120]);
for (const side of [-1, 1]) {
  addRoundedExteriorPart(70, 230, 730, 32, [side * 405, 300, -55]);
  const sideWindow = new THREE.Mesh(new THREE.PlaneGeometry(610, 245), cabinGlass);
  sideWindow.position.set(side * 365, 535, -80); sideWindow.rotation.y = side * Math.PI / 2; car.add(sideWindow); upperBodyMeshes.push(sideWindow);
}
const rearWindow = new THREE.Mesh(new THREE.PlaneGeometry(650, 250), cabinGlass);
rearWindow.position.set(0, 535, -650); rearWindow.rotation.y = Math.PI; car.add(rearWindow); upperBodyMeshes.push(rearWindow);
const pillarMaterial = new THREE.MeshStandardMaterial({ color: 0x252a2e, roughness: 0.65 });
const addCabinBar = (start, end, radius = 34) => {
  const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 10), pillarMaterial);
  bar.position.copy(a).add(b).multiplyScalar(0.5);
  bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
  bar.castShadow = true; car.add(bar); upperBodyMeshes.push(bar);
};
for (const side of [-1, 1]) {
  addCabinBar([side * 350, 330, 420], [side * 300, 730, 250], 12);
  addCabinBar([side * 350, 330, -600], [side * 300, 730, -500], 12);
}
const interiorMaterial = new THREE.MeshStandardMaterial({ color: 0x252b30, roughness: 0.82 });
const dashboard = new THREE.Mesh(new THREE.BoxGeometry(760, 65, 170), interiorMaterial);
dashboard.position.set(0, 135, 350); car.add(dashboard); cockpitMeshes.push(dashboard);
const seatMaterial = new THREE.MeshStandardMaterial({ color: 0x24272a, roughness: 0.9 });
for (const x of [-220, -250]) {
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(250, 75, 330), seatMaterial);
  cushion.position.set(x, 55, -430); car.add(cushion); cockpitMeshes.push(cushion);
  const back = new THREE.Mesh(new THREE.BoxGeometry(230, 300, 90), seatMaterial);
  back.position.set(x, 265, -650); back.rotation.x = -0.08; car.add(back); cockpitMeshes.push(back);
}
const steeringWheel3D = new THREE.Mesh(new THREE.TorusGeometry(72, 11, 12, 40), new THREE.MeshStandardMaterial({ color: 0x111519, roughness: 0.55 }));
steeringWheel3D.position.set(-250, 410, 260); car.add(steeringWheel3D); cockpitMeshes.push(steeringWheel3D);
const steeringHub3D = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 36, 16), new THREE.MeshStandardMaterial({ color: 0x525b62, metalness: 0.35, roughness: 0.5 }));
steeringHub3D.rotation.x = Math.PI / 2; steeringHub3D.position.set(-250, 410, 260); car.add(steeringHub3D); cockpitMeshes.push(steeringHub3D);
for (const angle of [0, Math.PI * 2 / 3, Math.PI * 4 / 3]) {
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(8, 72, 10), interiorMaterial);
  spoke.position.set(-250 + Math.sin(angle) * 34, 410 + Math.cos(angle) * 34, 260);
  spoke.rotation.z = -angle; car.add(spoke); cockpitMeshes.push(spoke);
}
const consoleBlock = new THREE.Mesh(new THREE.BoxGeometry(145, 75, 430), interiorMaterial);
consoleBlock.position.set(-35, 75, -30); car.add(consoleBlock); cockpitMeshes.push(consoleBlock);
const gearStick = new THREE.Mesh(new THREE.CylinderGeometry(12, 18, 145, 12), new THREE.MeshStandardMaterial({ color: 0x777e83, metalness: 0.7, roughness: 0.3 }));
gearStick.position.set(-35, 190, 145); gearStick.rotation.x = -0.12; car.add(gearStick); cockpitMeshes.push(gearStick);
const gearKnob = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 12), new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.35 }));
gearKnob.position.set(-35, 265, 135); car.add(gearKnob); cockpitMeshes.push(gearKnob);
const updateCabinShiftLever = () => {
  const leverZ = { parking: 220, reverse: 165, neutral: 110, forward: 55 }[driveMode] ?? 55;
  gearStick.position.set(-35, 190, leverZ);
  gearKnob.position.set(-35, 265, leverZ - 10);
};
const gearLabelCanvas = document.createElement('canvas');
gearLabelCanvas.width = 72; gearLabelCanvas.height = 288;
const gearLabelContext = gearLabelCanvas.getContext('2d');
gearLabelContext.fillStyle = '#111820'; gearLabelContext.fillRect(0, 0, 72, 288);
gearLabelContext.save();
gearLabelContext.translate(gearLabelCanvas.width / 2, gearLabelCanvas.height / 2);
gearLabelContext.rotate(Math.PI);
gearLabelContext.translate(-gearLabelCanvas.width / 2, -gearLabelCanvas.height / 2);
gearLabelContext.fillStyle = '#f2f4f5'; gearLabelContext.font = 'bold 34px sans-serif'; gearLabelContext.textAlign = 'center'; gearLabelContext.textBaseline = 'middle';
['P', 'R', 'N', 'D'].forEach((label, index) => gearLabelContext.fillText(label, 36, 36 + index * 72));
gearLabelContext.restore();
const gearLabel = new THREE.Mesh(new THREE.PlaneGeometry(56, 200), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(gearLabelCanvas), side: THREE.DoubleSide }));
gearLabel.rotation.x = -Math.PI / 2; gearLabel.position.set(75, 138, 145); car.add(gearLabel); cockpitMeshes.push(gearLabel);
// タイヤのグループを保存し、走行時に回転させます。
const wheels = [];
const tireMaterial = new THREE.MeshStandardMaterial({ color: 0x202124, roughness: 0.9 });
const hubMaterial = new THREE.MeshStandardMaterial({ color: 0xc8cbd0, metalness: 0.65, roughness: 0.3 });
for (const x of [-380, 380]) {
  for (const z of [-620, 650]) {
    const wheel = new THREE.Group();
    wheel.position.set(x, -130, z);
    wheel.userData.isFront = z > 0;
    const wheelSpin = new THREE.Group();
    wheel.userData.spinGroup = wheelSpin;
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(180, 180, 130, 32), tireMaterial);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wheelSpin.add(tire);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(92, 92, 136, 24), hubMaterial);
    hub.rotation.z = Math.PI / 2;
    wheelSpin.add(hub);
    wheel.add(wheelSpin);
    car.add(wheel);
    wheels.push(wheel);
  }
}

// 後方・斜め後方を映すミラー用カメラと、車体に取り付ける鏡面を作ります。
const mirrorViews = [];
const mirrorMeshes = [];
const exteriorMirrorMeshes = [];
const mirrorFrameMaterial = new THREE.MeshStandardMaterial({ color: 0x20262c, roughness: 0.55, metalness: 0.25 });
function addRearViewMirror(x, y, z, width, height, yaw, targetWidth = 256, targetHeight = 128, isExterior = false) {
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 36, height + 36, 30), mirrorFrameMaterial);
  frame.position.set(x, y, z);
  frame.rotation.y = Math.PI;
  car.add(frame);
  const target = new THREE.WebGLRenderTarget(targetWidth, targetHeight, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBFormat
  });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: target.texture }));
  glass.position.set(x, y, z - 16);
  glass.rotation.y = Math.PI;
  car.add(glass);
  mirrorMeshes.push(frame, glass);
  if (isExterior) {
  const sign = Math.sign(x);
  const stemStart = new THREE.Vector3(sign * 350, 360, z + 10);
  const stemEnd = new THREE.Vector3(x, y - height / 2 - 8, z);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(18, 24, stemStart.distanceTo(stemEnd), 10), mirrorFrameMaterial);
  stem.position.copy(stemStart).add(stemEnd).multiplyScalar(0.5);
  stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), stemEnd.sub(stemStart).normalize());
  car.add(stem);
  exteriorMirrorMeshes.push(frame, glass, stem);
}
  const mirrorCamera = new THREE.PerspectiveCamera(76, targetWidth / targetHeight, 10, 120000);
  mirrorViews.push({ camera: mirrorCamera, target, position: new THREE.Vector3(x, y, z - 20), yaw });
}
addRearViewMirror(50, 650, 280, 260, 90, 0, 384, 128);
addRearViewMirror(-430, 480, 340, 110, 70, 0.52, 256, 128, true);
addRearViewMirror(430, 480, 340, 110, 70, -0.52, 256, 128, true);

// 車の前後左右が分かるよう、車体の周囲に方角マークを表示します。
// 車の周囲に方角を示すラベルを描画して取り付けます。
const directionMarks = [];
function addDirectionMark(label, x, z) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(255,255,255,0.94)';
  context.beginPath();
  context.arc(128, 128, 112, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = '#17212d';
  context.lineWidth = 12;
  context.stroke();
  context.fillStyle = '#17212d';
  context.font = 'bold 150px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label, 128, 133);
  const texture = new THREE.CanvasTexture(canvas);
  const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  mark.position.set(x, 780, z);
  mark.scale.set(240, 240, 1);
  mark.visible = false;
  car.add(mark);
  directionMarks.push(mark);
}
addDirectionMark('N', 0, 1450);
addDirectionMark('E', -850, 0);
addDirectionMark('W', 850, 0);
addDirectionMark('S', 0, -1450);

// 押されているキーを記録し、押下・解放・ウィンドウ離脱を追跡します。
const keys = Object.create(null);
let driveMode = 'forward';
updateCabinShiftLever();
const driveModeSequence = ['parking', 'reverse', 'neutral', 'forward', 'neutral', 'reverse'];
let driveModeSequenceIndex = driveModeSequence.indexOf(driveMode);
const driveModeDisplay = document.getElementById('driveModeDisplay');
function updateDriveModeDisplay() {
  driveModeDisplay.querySelectorAll('.driveModeRow').forEach((row) => {
    row.classList.toggle('active', row.dataset.mode === driveMode);
  });
}
updateDriveModeDisplay();
window.addEventListener('keydown', (event) => {
  if (['KeyW', 'KeyS', 'KeyA', 'KeyD'].includes(event.code)) event.preventDefault();
  if (event.code === 'KeyS' && !event.repeat) {
    driveModeSequenceIndex = (driveModeSequenceIndex + 1) % driveModeSequence.length;
    driveMode = driveModeSequence[driveModeSequenceIndex];
    if (driveMode === 'parking') speed = 0;
    updateDriveModeDisplay();
    updateCabinShiftLever();
  }
  keys[event.key] = true;
  keys[event.code] = true;
});
window.addEventListener('keyup', (event) => {
  keys[event.key] = false; keys[event.code] = false;
});
window.addEventListener('blur', () => {
  for (const key in keys) keys[key] = false;
});


// UIパネル操作は専用クラスに委譲します。
new ControlsPanel();

const debugModeToggle = document.getElementById("debugModeToggle");
debugModeToggle.addEventListener("click", () => {
  const enabled = debugModeToggle.getAttribute("aria-pressed") !== "true";
  debugModeToggle.setAttribute("aria-pressed", String(enabled));
  debugModeToggle.textContent = enabled ? "on" : "off";
  debugModeToggle.classList.toggle("active", enabled);
  directionMarks.forEach((mark) => { mark.visible = enabled; });
  if (enabled) {
    savedSceneVisibility = new Map(scene.children.map((object) => [object, object.visible]));
    scene.children.forEach((object) => { object.visible = object === debugTiles || object === debugTrailGroup; });
    debugTiles.visible = true;
    debugTrailGroup.visible = true;
    scene.background.setHex(0x202428);
    scene.fog = null;
  } else {
    if (savedSceneVisibility) {
      savedSceneVisibility.forEach((visible, object) => { object.visible = visible; });
      savedSceneVisibility = null;
    }
    debugTiles.visible = false;
    debugTrailGroup.visible = false;
    const skyColor = nightMode ? 0x081426 : 0xb9d9ef;
    scene.background.setHex(skyColor);
    scene.fog = new THREE.Fog(skyColor, 12000, 150000);
  }
});
// 車速・車の進行向き・カメラ向き・一人称視点の状態を保持します。
let speed = 0;
let simulationElapsed = 0;
let lastSpeedSampleTime = -Infinity;
const speedHistory = [];
function recordSpeedSample(force = false) {
  if (!force && simulationElapsed - lastSpeedSampleTime < 0.1) return;
  const sample = { time: simulationElapsed, speed: Math.abs(speed * 0.0036) };
  const previous = speedHistory[speedHistory.length - 1];
  if (previous && Math.abs(previous.time - sample.time) < 0.000001) speedHistory[speedHistory.length - 1] = sample;
  else speedHistory.push(sample);
  lastSpeedSampleTime = simulationElapsed;
}
recordSpeedSample(true);
let falling = false;
let fallSpeed = 0;
let fallDirection = 0;
let fallAlongDirection = 0;
let movementYaw = car.rotation.y;
let cameraYaw = roadYaw(playerStartZ);
let firstPersonView = false;
let cockpitVisible = true;
let firstPersonLookYaw = 0;
let firstPersonLookPitch = -0.18;
let thirdPersonLookPitch = 0;
let isDraggingView = false;
let previousPointerX = 0;
let previousPointerY = 0;
renderer.domElement.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  isDraggingView = true;
  previousPointerX = event.clientX;
  previousPointerY = event.clientY;
  renderer.domElement.setPointerCapture(event.pointerId);
});
renderer.domElement.addEventListener('pointermove', (event) => {
  if (!isDraggingView) return;
  const deltaX = event.clientX - previousPointerX;
  const deltaY = event.clientY - previousPointerY;
  previousPointerX = event.clientX;
  previousPointerY = event.clientY;
  if (firstPersonView) {
    firstPersonLookYaw = THREE.Math.clamp(firstPersonLookYaw + deltaX * 0.004, -1.35, 1.35);
    firstPersonLookPitch = THREE.Math.clamp(firstPersonLookPitch - deltaY * 0.003, -0.55, 0.55);
  } else {
    cameraYaw -= deltaX * 0.004;
    thirdPersonLookPitch = THREE.Math.clamp(thirdPersonLookPitch - deltaY * 0.003, -0.35, 0.55);
  }
});
renderer.domElement.addEventListener('pointerup', () => { isDraggingView = false; });
renderer.domElement.addEventListener('pointercancel', () => { isDraggingView = false; });
function resetCarPosition() {
  restoreTileTrailResultView();
  clearTrailTiles();
  trailTileMaterial.color.setHex(0xffb52e);
  accidentConfirmed = false;
  accidentPending = false;
  document.getElementById('accidentOverlay').classList.remove('slow-motion');
  document.getElementById('accidentOverlay').hidden = true;
  document.getElementById('goalOverlay').hidden = true;
  goalReached = false;
  car.position.copy(roadSidePoint(playerStartZ, -roadHalfWidth * 0.5));
  car.position.y = 234;
  car.rotation.set(0, roadForwardYaw(playerStartZ), 0);
  recordCurrentTrailPosition();
  speed = 0;
  simulationElapsed = 0;
  lastSpeedSampleTime = -Infinity;
  speedHistory.length = 0;
  recordSpeedSample(true);
  driveMode = 'forward';
  driveModeSequenceIndex = driveModeSequence.indexOf(driveMode);
  updateDriveModeDisplay();
  updateCabinShiftLever();
  falling = false;
  fallSpeed = 0;
  fallDirection = 0;
  fallAlongDirection = 0;
  movementYaw = roadForwardYaw(playerStartZ);
  cameraYaw = roadYaw(playerStartZ);
  for (const key in keys) keys[key] = false;
}
// UI部品を取得し、スライダーやボタンの操作をゲーム状態へ反映します。
const speedControl = document.getElementById('speedControl');
const speedValue = document.getElementById('speedValue');
const currentSpeedValue = document.getElementById("currentSpeedValue");
speedControl.addEventListener('input', () => { speedValue.textContent = `${Number(speedControl.value).toFixed(1)}倍`; });
document.getElementById('cameraLeft').addEventListener('click', () => { if (firstPersonView) firstPersonLookYaw = THREE.Math.clamp(firstPersonLookYaw - Math.PI / 2, -1.35, 1.35); else cameraYaw += Math.PI / 2; });
document.getElementById('cameraRight').addEventListener('click', () => { if (firstPersonView) firstPersonLookYaw = THREE.Math.clamp(firstPersonLookYaw + Math.PI / 2, -1.35, 1.35); else cameraYaw -= Math.PI / 2; });
document.getElementById('cameraMode').addEventListener('click', (event) => {
  firstPersonView = !firstPersonView;
  event.currentTarget.textContent = firstPersonView ? '三人称視点' : '一人称視点';
  document.body.classList.toggle('first-person', firstPersonView);
});
const cockpitSpeed = document.getElementById('cockpitSpeed');
const steeringWheel = document.getElementById('steeringWheel');
const cockpitOverlay = document.getElementById('cockpitOverlay');
const cockpitToggle = document.getElementById('cockpitToggle');
cockpitToggle.addEventListener('click', () => {
  cockpitVisible = !cockpitVisible;
  document.body.classList.toggle('cockpit-hidden', !cockpitVisible);
  cockpitToggle.textContent = cockpitVisible ? '一人称内装を隠す' : '一人称内装を表示';
  cockpitToggle.setAttribute('aria-pressed', String(cockpitVisible));
});
const guardrailToggle = document.getElementById('guardrailToggle');
guardrailToggle.addEventListener('click', () => {
  guardrailsVisible = !guardrailsVisible;
  for (const rail of guardrailMeshes) rail.visible = guardrailsVisible;
  guardrailToggle.textContent = guardrailsVisible ? 'ガードレールを消す' : 'ガードレールを出す';
  guardrailToggle.setAttribute('aria-pressed', String(guardrailsVisible));
});
// フレーム間の経過時間を測り、動きを画面更新頻度に左右されにくくします。
let beamMode = "off";
let trafficBeamOn = false;
let nightMode = false;
let activeSignal = null;
let signalElapsed = 0;
const timeOfDayButton = document.getElementById('timeOfDayButton');
const leftSignalButton = document.getElementById('leftSignalButton');
const rightSignalButton = document.getElementById('rightSignalButton');
function setSignal(side) {
  activeSignal = activeSignal === side ? null : side;
  for (const [name, button] of [['left', leftSignalButton], ['right', rightSignalButton]]) {
    const isActive = activeSignal === name;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }
}
timeOfDayButton.addEventListener('click', () => {
  nightMode = !nightMode;
  const skyColor = nightMode ? 0x081426 : 0xb9d9ef;
  scene.background.setHex(skyColor);
  scene.fog.color.setHex(skyColor);
  ambientLight.intensity = nightMode ? 0.3 : 2;
  sun.intensity = nightMode ? 0.15 : 2;
  timeOfDayButton.textContent = nightMode ? '昼にする' : '夜にする';
  timeOfDayButton.classList.toggle('active', nightMode);
  timeOfDayButton.setAttribute('aria-pressed', String(nightMode));
});
function updateTrafficHeadlights(vehicle) {
  for (const bulb of vehicle.userData.headlightBulbs || []) {
    bulb.material.emissive.setHex(trafficBeamOn ? 0xffe48a : 0x000000);
    bulb.material.emissiveIntensity = 3.5;
  }
  for (const spot of vehicle.userData.headlightSpots || []) {
    spot.intensity = trafficBeamOn ? 30 : 0;
    spot.distance = trafficBeamOn ? 24000 : 0;
    spot.angle = Math.PI / 4;
    spot.penumbra = 0.4;
  }
}
function setTrafficBeamOn(enabled) {
  trafficBeamOn = enabled;
  for (const vehicle of oncomingCars) updateTrafficHeadlights(vehicle);
  const button = document.getElementById('trafficHeadlightToggleButton');
  button.textContent = enabled ? '消灯' : '点灯';
  button.setAttribute('aria-pressed', String(enabled));
  button.classList.toggle('active', enabled);
}
function setBeamMode(mode) {
  beamMode = beamMode === mode ? 'off' : mode;
  const lowOn = beamMode === 'low';
  const highOn = beamMode === 'high';
  for (const bulb of headlightBulbs) {
    bulb.material.emissive.setHex(beamMode === 'off' ? 0x000000 : 0xffe48a);
    bulb.material.emissiveIntensity = highOn ? 3.5 : 2.2;
  }
  for (const spot of headlightSpots) {
    spot.intensity = lowOn ? 9 : highOn ? 22 : 0;
    spot.distance = lowOn ? 7000 : highOn ? 16000 : 0;
    spot.angle = lowOn ? Math.PI / 6 : Math.PI / 5;
    spot.penumbra = 0.35;
  }
}
document.getElementById('trafficHeadlightToggleButton').addEventListener('click', () => setTrafficBeamOn(!trafficBeamOn));
leftSignalButton.addEventListener('click', () => setSignal('left'));
rightSignalButton.addEventListener('click', () => setSignal('right'));
window.addEventListener('keydown', (event) => {
  if (event.repeat) return;
  const key = event.key.toLowerCase();
  if (key === 'r') {
    event.preventDefault();
    resetCarPosition();
  } else if (key === 'l') {
    event.preventDefault();
    setBeamMode(beamMode === 'off' ? 'low' : 'off');
  } else if (key === 'o') {
    event.preventDefault();
    setBeamMode(beamMode === 'low' ? 'high' : 'low');
  }
});

const clock = new THREE.Clock();
// car3.html と同じ車種・速度設定を使い、対向車線の道路端に出します。
const oncomingCars = [];
function makeTrafficCar() {
  const kind = document.getElementById('trafficType').value;
  const size = Number(document.getElementById('trafficSize').value);
  const speed = Number(document.getElementById('trafficSpeed').value) / 0.0036;
  const configs = {
    car: { width: 900, height: 400, length: 2000, wheelX: 520, wheelZ: [-620, 650], cabin: true },
    truck: { width: 1050, height: 550, length: 3000, wheelX: 600, wheelZ: [-1050, 1050], cabin: true },
    bicycle: { width: 180, height: 1500, length: 1500, wheelX: 0, wheelZ: [-520, 520], cabin: false }
  };
  const cfg = configs[kind];
  const vehicle = new THREE.Group();
  vehicle.userData.headlightBulbs = [];
  vehicle.userData.headlightSpots = [];
  if (kind !== 'bicycle') {
    const shell = new THREE.Mesh(new THREE.BoxGeometry(cfg.width, cfg.height, cfg.length), new THREE.MeshStandardMaterial({ color: [0x2878c7, 0xf4c542, 0xeeeeee, 0x38a06c][Math.floor(Math.random() * 4)], roughness: 0.55 }));
    shell.position.y = -20;
    shell.castShadow = true;
    vehicle.add(shell);
  }
  if (cfg.cabin) {
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(cfg.width * 0.84, cfg.height * 0.82, cfg.length * 0.52), new THREE.MeshStandardMaterial({ color: 0x383a3d, roughness: 0.65 }));
    cabin.position.set(0, cfg.height * 0.82, -cfg.length * 0.06);
    vehicle.add(cabin);
    if (kind === 'truck') {
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(cfg.width * 0.92, 850, cfg.length * 0.58), new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.8 }));
      cargo.position.set(0, 600, -cfg.length * 0.18);
      cargo.castShadow = true;
      vehicle.add(cargo);
    }
  } else if (kind === 'bicycle') {
    const wheelMaterial = new THREE.MeshStandardMaterial({ color: 0x202124, roughness: 0.9 });
    for (const z of cfg.wheelZ) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(340, 340, 42, 32), wheelMaterial);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(0, 40, z);
      vehicle.add(wheel);
    }
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xd9382b, roughness: 0.55 });
    const addBar = (a, b, radius = 24) => {
      const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, start.distanceTo(end), 12), frameMat);
      bar.position.copy(start).add(end).multiplyScalar(0.5);
      bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.sub(start).normalize());
      vehicle.add(bar);
    };
    addBar([0, 40, -520], [0, 520, -100]); addBar([0, 520, -100], [0, 40, 520]);
    addBar([0, 40, -520], [0, 40, 520]); addBar([0, 40, 520], [0, 520, -100]);
    addBar([0, 520, -100], [0, 650, 180], 18);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(150, 420, 180), new THREE.MeshStandardMaterial({ color: 0x26384a, roughness: 0.8 }));
    torso.position.set(0, 850, -20); vehicle.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(105, 16, 16), new THREE.MeshStandardMaterial({ color: 0xd8a47c }));
    head.position.set(0, 1160, 80); vehicle.add(head);
  }
  for (const z of (kind === 'bicycle' ? [] : cfg.wheelZ)) {
    for (const side of (cfg.wheelX ? [-1, 1] : [0])) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(180, 180, 130, 24), tireMaterial);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * cfg.wheelX, -cfg.height * 0.28, z);
      vehicle.add(wheel);
    }
  }
  // 対向車の前照灯と照射ライトを車体の前端に取り付けます。
  const trafficBulbMaterial = new THREE.MeshStandardMaterial({ color: 0xfff1b0, emissive: 0x000000, emissiveIntensity: 2.5 });
  for (const x of (cfg.width > 400 ? [-cfg.width * 0.32, cfg.width * 0.32] : [0])) {
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(130, 90, 35), trafficBulbMaterial.clone());
    bulb.position.set(x, cfg.height * 0.18, cfg.length / 2 + 12);
    vehicle.add(bulb);
    vehicle.userData.headlightBulbs.push(bulb);
  }
  const trafficLightTarget = new THREE.Object3D();
  trafficLightTarget.position.set(0, cfg.height * 0.12, cfg.length / 2 + 8000);
  vehicle.add(trafficLightTarget);
  const trafficSpot = new THREE.SpotLight(0xffefc4, 0, 13000, Math.PI / 5, 0.4, 1.2);
  trafficSpot.position.set(0, cfg.height * 0.18, cfg.length / 2);
  trafficSpot.target = trafficLightTarget;
  vehicle.add(trafficSpot);
  vehicle.userData.headlightSpots.push(trafficSpot);
  vehicle.scale.setScalar(size * (kind === 'bicycle' ? 1 : 1.7));
  vehicle.userData.travelSpeed = speed;
  vehicle.userData.laneChangeRate = kind === 'truck' ? 1 : kind === 'bicycle' ? 4 : 3;
  vehicle.userData.kind = kind;
  const vehicleScale = size * (kind === 'bicycle' ? 1 : 1.7);
  vehicle.userData.worldY = kind === 'bicycle' ? 307 * size : (cfg.height * 0.28 + 180) * vehicleScale - 293;
  vehicle.userData.laneOffset = roadHalfWidth - (cfg.width * vehicleScale) / 2 - 120;
  vehicle.userData.halfWidth = cfg.width * vehicleScale / 2;
  vehicle.userData.halfLength = cfg.length * vehicleScale / 2;
  vehicle.userData.alongZ = -roadHalfLength + 5000;
  vehicle.position.copy(roadSidePoint(vehicle.userData.alongZ, vehicle.userData.laneOffset));
  vehicle.position.y = vehicle.userData.worldY;
  vehicle.rotation.y = roadYaw(vehicle.userData.alongZ);
  scene.add(vehicle);
  oncomingCars.push(vehicle);
  updateTrafficHeadlights(vehicle);
}
document.getElementById('spawnTrafficButton').addEventListener('click', makeTrafficCar);
document.getElementById('trafficSize').addEventListener('input', (event) => { document.getElementById('trafficSizeValue').textContent = `${Number(event.target.value).toFixed(1)}倍`; });
document.getElementById('trafficSpeed').addEventListener('input', (event) => { document.getElementById('trafficSpeedValue').textContent = `${event.target.value} km/h`; });
function finishCourse() {
  recordCurrentTrailPosition();
  recordSpeedSample(true);
  showTileTrailResult(true);
  goalReached = true;
  speed = 0;
  for (const key in keys) keys[key] = false;
  document.getElementById('goalOverlay').hidden = false;
}
function finishAccidentSequence() {
  accidentPending = false;
  accidentConfirmed = true;
  const overlay = document.getElementById('accidentOverlay');
  overlay.hidden = true;
  overlay.classList.remove('slow-motion');
  showTileTrailResult(false);
}
function confirmAccident(vehicleCollision = false) {
  if (accidentPending || accidentConfirmed) return;
  recordCurrentTrailPosition();
  recordSpeedSample(true);
  for (const key in keys) keys[key] = false;
  const overlay = document.getElementById('accidentOverlay');
  const label = document.getElementById('accidentStatusText');
  if (vehicleCollision) {
    speed *= 0.35;
    accidentPending = true;
    accidentStartedAt = performance.now();
    overlay.classList.add('slow-motion');
    label.textContent = '';
    overlay.hidden = false;
    return;
  }
  speed = 0;
  showTileTrailResult(false);
  accidentConfirmed = true;
  label.textContent = '事故確定';
  overlay.hidden = false;
}
// 毎フレーム呼び出され、運転・路面判定・カメラを更新して描画します。
function draw() {
  requestAnimationFrame(draw);
  if (accidentPending) {
    const now = performance.now();
    if (now - accidentStartedAt >= 2000) finishAccidentSequence();
  }
  if (accidentConfirmed || goalReached) {
    renderer.render(scene, camera);
    return;
  }
    const dt = Math.min(clock.getDelta(), 0.05) * (accidentPending ? 0.2 : 1);
  simulationElapsed += dt;
  const playerRoadPosition = roadCoordinates(car.position.x, car.position.z);
  if (!accidentPending && playerRoadPosition.alongZ <= finishZ && Math.abs(playerRoadPosition.lateral) < roadHalfWidth) {
    finishCourse();
    renderer.render(scene, camera);
    return;
  }
  for (let index = oncomingCars.length - 1; index >= 0; index--) {
    const vehicle = oncomingCars[index];
    vehicle.userData.alongZ += vehicle.userData.travelSpeed * dt;
    vehicle.position.copy(roadSidePoint(vehicle.userData.alongZ, vehicle.userData.laneOffset));
    vehicle.position.y = vehicle.userData.worldY;
    vehicle.rotation.y = roadYaw(vehicle.userData.alongZ);
    const vehicleRoadPosition = roadCoordinates(vehicle.position.x, vehicle.position.z);
    const playerHalfWidth = 900 * car.scale.x / 2;
    const playerHalfLength = 2000 * car.scale.z / 2;
    if (!accidentPending && Math.abs(vehicleRoadPosition.lateral - playerRoadPosition.lateral) <= vehicle.userData.halfWidth + playerHalfWidth
      && Math.abs(vehicleRoadPosition.alongZ - playerRoadPosition.alongZ) <= vehicle.userData.halfLength + playerHalfLength) {
      confirmAccident(true);
      renderer.render(scene, camera);
      return;
    }
    if (vehicle.userData.alongZ > roadHalfLength + 1000 || vehicle.userData.alongZ > playerRoadPosition.alongZ + 18000) {
      scene.remove(vehicle);
      oncomingCars.splice(index, 1);
    }
  }
  // Qキーでブレーキをかけ、後進中は赤ランプを点灯します。
  const braking = keys.KeyQ;
  const reverseLamp = driveMode === 'reverse' && speed < -1;
  for (const lamp of rearLamps) {
    lamp.material.emissive.setHex(braking || reverseLamp ? 0xff0000 : 0x000000);
    lamp.material.color.setHex(braking || reverseLamp ? 0xff2525 : 0x4d0808);
  }
  signalElapsed += dt;
  const signalLit = activeSignal !== null && Math.floor(signalElapsed / 0.45) % 2 === 0;
  for (const [side, lamps] of Object.entries(signalLamps)) {
    for (const lamp of lamps) {
      const on = side === activeSignal && signalLit;
      lamp.material.emissive.setHex(on ? 0xff9d00 : 0x000000);
      lamp.material.color.setHex(on ? 0xffb21c : 0x5a3200);
    }
  }
  // 前輪駆動として、前輪が路肩を越えた側の駆動力と操舵を弱めます。
  car.updateMatrixWorld(true);
  let frontWheelOffRoad = false;
  let frontWheelOffSide = 0;
  let groundedFrontWheels = 0;
  const frontWheelPosition = new THREE.Vector3();
  for (const wheel of wheels) {
    if (wheel.position.z <= 0) continue;
    wheel.getWorldPosition(frontWheelPosition);
    const wheelRoadPosition = roadCoordinates(frontWheelPosition.x, frontWheelPosition.z);
    const onSurface = isOnDrivingSurface(frontWheelPosition.x, frontWheelPosition.z);
    const wheelBottom = frontWheelPosition.y - 180 * car.scale.y;
    const hasDirectContact = onSurface && wheelBottom <= roadSurfaceY + 35;
    if (hasDirectContact) groundedFrontWheels++;
    const outsideSide = !onSurface;
    const outsideEnd = Math.abs(wheelRoadPosition.alongZ) > roadHalfLength;
    if (outsideSide || outsideEnd) {
      frontWheelOffRoad = true;
      if (outsideSide) frontWheelOffSide = Math.sign(wheelRoadPosition.lateral);
    }
  }
  // Wキーでアクセルを踏み、Sキーで切り替えたギアに応じて加速します。
  currentSpeedValue.textContent = `${Math.abs(speed * 0.0036).toFixed(1)} km/h`;
  if (cockpitSpeed) cockpitSpeed.textContent = `${Math.abs(speed * 0.0036).toFixed(0)}`;
  const speedMultiplier = Number(speedControl.value);
  const frontDriveGrip = (groundedFrontWheels / 2) * (frontWheelOffRoad ? 0.28 : 1);
  const canDriveFromGround = groundedFrontWheels > 0 && !falling;
  const maxSpeed = 11111.11 * speedMultiplier;
  if (keys.KeyW && canDriveFromGround && !keys.KeyQ && driveMode === 'forward') speed = Math.min(speed + 1800 * speedMultiplier * frontDriveGrip * dt, maxSpeed);
  else if (keys.KeyW && canDriveFromGround && !keys.KeyQ && driveMode === 'reverse') speed = Math.max(speed - 1800 * speedMultiplier * frontDriveGrip * dt, -1000 * speedMultiplier);
  else if (keys.KeyQ) speed = Math.abs(speed) < 2200 * speedMultiplier * dt ? 0 : speed - Math.sign(speed) * 2200 * speedMultiplier * dt;
  else speed *= Math.pow(0.985, dt * 60);
  recordSpeedSample();
  const steering = (keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0);
  if (steeringWheel) steeringWheel.style.transform = `translateX(-50%) rotate(${steering * 18}deg)`;
  if (cockpitOverlay) cockpitOverlay.style.setProperty('--cockpit-shift', `${-Math.sin(firstPersonView ? firstPersonLookYaw : 0) * Math.min(240, window.innerWidth * 0.12)}px`);
  const frontWheelSteerAngle = steering * 0.45;
  for (const wheel of wheels) {
    if (wheel.userData.isFront) wheel.rotation.y = frontWheelSteerAngle;
  }
  // 停車中は前輪だけが向きを変え、車体は走行速度があるときだけ旋回します。
  if (steering !== 0 && groundedFrontWheels > 0 && Math.abs(speed) > 5) {
    let turnAmount = steering * 0.9 * dt * Math.sign(speed);
    if (frontWheelOffSide !== 0) {
      const roadPosition = roadCoordinates(car.position.x, car.position.z);
      const lateralSteerDirection = Math.sign(steering * (Math.cos(car.rotation.y) * roadPosition.sideX - Math.sin(car.rotation.y) * roadPosition.sideZ));
      if (lateralSteerDirection === frontWheelOffSide) turnAmount *= 0.25;
    }
    movementYaw += turnAmount;
    // 前輪で操舵し、後輪車軸の中央を基準に車体を旋回させます。
    const rearAxlePivot = new THREE.Vector3(0, -130, -620);
    car.updateMatrixWorld(true);
    const pivotBeforeTurn = car.localToWorld(rearAxlePivot.clone());
    car.rotation.y += turnAmount;
    car.updateMatrixWorld(true);
    const pivotAfterTurn = car.localToWorld(rearAxlePivot.clone());
    car.position.add(pivotBeforeTurn.sub(pivotAfterTurn));
  }
  // 各タイヤが道路面に掛かっているか調べ、支えを失ったタイヤ側へ車体を傾けます。
  car.updateMatrixWorld(true);
  let supportedLeft = 0;
  let supportedRight = 0;
  let supportedFront = 0;
  let supportedRear = 0;
  const wheelPosition = new THREE.Vector3();
  for (const wheel of wheels) {
    wheel.getWorldPosition(wheelPosition);
    const hasRoad = isOnDrivingSurface(wheelPosition.x, wheelPosition.z);
    const wheelBottom = wheelPosition.y - 180 * car.scale.y;
    if (!hasRoad || wheelBottom > roadSurfaceY + 35) continue;
    if (wheel.position.x < 0) supportedLeft++; else supportedRight++;
    if (wheel.position.z > 0) supportedFront++; else supportedRear++;
  }
  const supportedWheels = supportedLeft + supportedRight;
  const centerOfGravityWorld = car.localToWorld(centerOfGravityLocal.clone());
  const carRoadPosition = roadCoordinates(centerOfGravityWorld.x, centerOfGravityWorld.z);
  const localRightAcross = Math.cos(car.rotation.y) * carRoadPosition.sideX - Math.sin(car.rotation.y) * carRoadPosition.sideZ;
  const localForwardAlong = (Math.sin(car.rotation.y) * carRoadPosition.slope + Math.cos(car.rotation.y)) / carRoadPosition.scale;
  const carHalfWidth = 900 * car.scale.x / 2;
  const carHalfLength = 2000 * car.scale.z / 2;
  const localForwardAcross = Math.sin(car.rotation.y) * carRoadPosition.sideX + Math.cos(car.rotation.y) * carRoadPosition.sideZ;
  const localRightAlong = (Math.cos(car.rotation.y) * carRoadPosition.slope - Math.sin(car.rotation.y)) / carRoadPosition.scale;
  const extentAcross = Math.abs(localForwardAcross) * carHalfLength + Math.abs(localRightAcross) * carHalfWidth;
  const extentAlong = Math.abs(localForwardAlong) * carHalfLength + Math.abs(localRightAlong) * carHalfWidth;
  const carOnTurnout = isInsideTurnout(
    carRoadPosition.alongZ,
    carRoadPosition.lateral,
    extentAlong,
    extentAcross + turnoutGuardrailClearance
  );
  if (!carOnTurnout && Math.abs(carRoadPosition.lateral) >= roadHalfWidth + carHalfWidth / 2) {
    falling = true;
    fallDirection = Math.sign(carRoadPosition.lateral);
    for (const key in keys) keys[key] = false;
  }
  if (supportedWheels === 0 && !falling) {
    falling = true;
    fallDirection = Math.sign(carRoadPosition.lateral);
    fallAlongDirection = Math.sign(carRoadPosition.alongZ);
    for (const key in keys) keys[key] = false;
  }
  let targetRoll = (supportedRight - supportedLeft) * 0.25;
  let targetPitch = (supportedRear - supportedFront) * 0.25;
  if (supportedWheels === 0) {
    targetRoll = Math.abs(carRoadPosition.lateral) > roadHalfWidth ? Math.sign(carRoadPosition.lateral) * 0.55 : 0;
    targetPitch = Math.abs(carRoadPosition.alongZ) > roadHalfLength ? -Math.sign(carRoadPosition.alongZ) * 0.55 : 0;
  }
  if (falling) {
    if (fallDirection !== 0) targetRoll = -fallDirection * Math.sign(localRightAcross) * 0.8;
    if (fallAlongDirection !== 0) targetPitch = fallAlongDirection * Math.sign(localForwardAlong) * 0.8;
  }
  const centerOfGravityBeforeTilt = car.localToWorld(centerOfGravityLocal.clone());
  car.rotation.z += (targetRoll - car.rotation.z) * Math.min(1, dt * 2.5);
  car.rotation.x += (targetPitch - car.rotation.x) * Math.min(1, dt * 2.5);
  car.updateMatrixWorld(true);
  const centerOfGravityAfterTilt = car.localToWorld(centerOfGravityLocal.clone());
  car.position.add(centerOfGravityBeforeTilt.sub(centerOfGravityAfterTilt));
  const rolloverLimit = 0.48;
  if (!falling && Math.max(Math.abs(car.rotation.z), Math.abs(car.rotation.x)) >= rolloverLimit) {
    falling = true;
    if (Math.abs(car.rotation.z) >= Math.abs(car.rotation.x)) fallDirection = Math.sign(-car.rotation.z * localRightAcross);
    else fallAlongDirection = Math.sign(car.rotation.x * localForwardAlong);
    for (const key in keys) keys[key] = false;
  }
  if (falling) {
    if (fallDirection !== 0) {
      const currentRoadPosition = roadCoordinates(car.position.x, car.position.z);
      const slidingPosition = roadSidePoint(currentRoadPosition.alongZ, currentRoadPosition.lateral + fallDirection * 700 * dt);
      car.position.x = slidingPosition.x;
      car.position.z = slidingPosition.z;
    }
    if (fallAlongDirection !== 0) {
      const currentRoadPosition = roadCoordinates(car.position.x, car.position.z);
      const slidingPosition = roadSidePoint(currentRoadPosition.alongZ + fallAlongDirection * 700 * dt, currentRoadPosition.lateral);
      car.position.x = slidingPosition.x;
      car.position.z = slidingPosition.z;
    }
    if (supportedWheels === 0) {
      fallSpeed += 1800 * dt;
      car.position.y -= fallSpeed * dt;
    } else {
      fallSpeed = 0;
    }
    if (car.position.y < roadSurfaceY - 800) confirmAccident();
  }
  if (Math.abs(speed) > 5) {


        car.position.x += Math.sin(movementYaw) * speed * dt;
    car.position.z += Math.cos(movementYaw) * speed * dt;
    for (const wheel of wheels) wheel.userData.spinGroup.rotation.x += speed * dt / 180;
  }
  // ガードレール表示中は車体の外周がレールを越えない位置で止めます。
  if (guardrailsVisible && !falling) {
    const halfWidth = 900 * car.scale.x / 2;
    const halfLength = 2000 * car.scale.z / 2;
    const roadPosition = roadCoordinates(car.position.x, car.position.z);
    const forwardX = Math.sin(car.rotation.y);
    const forwardZ = Math.cos(car.rotation.y);
    const rightX = Math.cos(car.rotation.y);
    const rightZ = -Math.sin(car.rotation.y);
    const extentAcross = Math.abs(forwardX * roadPosition.sideX + forwardZ * roadPosition.sideZ) * halfLength
      + Math.abs(rightX * roadPosition.sideX + rightZ * roadPosition.sideZ) * halfWidth;
    const extentAlong = Math.abs(forwardX * roadPosition.slope / roadPosition.scale + forwardZ / roadPosition.scale) * halfLength
      + Math.abs(rightX * roadPosition.slope / roadPosition.scale + rightZ / roadPosition.scale) * halfWidth;
    const carOnTurnout = isInsideTurnoutOuterGuardrail(
      roadPosition.alongZ,
      roadPosition.lateral,
      extentAcross + turnoutGuardrailClearance
    );
    const maxLateral = roadHalfWidth + 120 - 48 - extentAcross;
    let minLateral = -maxLateral;
    if (carOnTurnout) {
      const turnoutStation = turnoutStations.find((station) => Math.abs(roadPosition.alongZ - station) <= turnoutLongitudinalRadius + 1000);
      const longitudinalRatio = (roadPosition.alongZ - turnoutStation) / turnoutLongitudinalRadius;
      const turnoutWidth = turnoutLateralRadius * Math.sqrt(Math.max(0, 1 - longitudinalRatio * longitudinalRatio));
      const outerLateral = turnoutSide * (roadHalfWidth + turnoutWidth + 300);
      minLateral = outerLateral - turnoutSide * (extentAcross + 48);
    }
    const maxAlong = roadHalfLength - extentAlong - 40;
    const stoppedLateral = THREE.Math.clamp(roadPosition.lateral, minLateral, maxLateral);
    const stoppedAlong = THREE.Math.clamp(roadPosition.alongZ, -maxAlong, maxAlong);
    if (stoppedLateral !== roadPosition.lateral || stoppedAlong !== roadPosition.alongZ) {
      const safePosition = roadSidePoint(stoppedAlong, stoppedLateral);
      car.position.x = safePosition.x;
      car.position.z = safePosition.z;
      speed = 0;
    }
  }

  // 道路面がタイヤを支え、車体が路面を突き抜けないよう下側を止めます。
  car.updateMatrixWorld(true);
  let roadContactLift = 0;
  for (const wheel of wheels) {
    wheel.getWorldPosition(wheelPosition);
    const wheelRoadPosition = roadCoordinates(wheelPosition.x, wheelPosition.z);
    const hasRoad = isOnDrivingSurface(wheelPosition.x, wheelPosition.z);
    if (!hasRoad) continue;
    const wheelBottom = wheelPosition.y - 180 * car.scale.y;
    roadContactLift = Math.max(roadContactLift, roadSurfaceY - wheelBottom);
  }
  if (roadContactLift > 0) car.position.y += roadContactLift;

  recordCurrentTrailPosition();
  if (accidentConfirmed || goalReached) {
    renderer.render(scene, camera);
    return;
  }

  // カメラの向きは車のハンドル操作から独立。ボタンで90度ずつ切り替えます。
  if (firstPersonView) {
    const cameraPosition = car.localToWorld(new THREE.Vector3(-250, 520, -200));
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(car.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(car.quaternion);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(car.quaternion).applyAxisAngle(up, firstPersonLookYaw).applyAxisAngle(right, -firstPersonLookPitch);
    camera.position.copy(cameraPosition);
    camera.lookAt(cameraPosition.clone().addScaledVector(forward, 5000));
  } else {
    const cameraBehind = new THREE.Vector3(Math.sin(cameraYaw), 0, Math.cos(cameraYaw));
    const target = car.position.clone().add(new THREE.Vector3(0, 180, 0));
    const cameraPosition = car.position.clone().addScaledVector(cameraBehind, 4200);
    cameraPosition.y += 2300 - thirdPersonLookPitch * 2800;
    camera.position.lerp(cameraPosition, 1 - Math.pow(0.001, dt));
    camera.lookAt(target);
  }
  // 一人称でも外装を見せ、内装ボタンで外装と3D内装をまとめて切り替えます。
  upperBodyMeshes.forEach((mesh) => { mesh.visible = !firstPersonView || cockpitVisible; });
  cockpitMeshes.forEach((mesh) => { mesh.visible = cockpitVisible; });
  if (firstPersonView && cockpitVisible) {
    for (const mesh of mirrorMeshes) mesh.visible = false;
    const carWorldQuaternion = car.getWorldQuaternion(new THREE.Quaternion());
    for (const view of mirrorViews) {
      view.camera.position.copy(car.localToWorld(view.position.clone()));
      const localRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, view.yaw, 0));
      view.camera.quaternion.copy(carWorldQuaternion).multiply(localRotation);
      renderer.setRenderTarget(view.target);
      renderer.render(scene, view.camera);
    }
    renderer.setRenderTarget(null);
  }
  // 実物のミラーは一人称のときだけ車体に表示し、柱とハンドルは固定UIのままにします。
  mirrorMeshes.forEach((mesh) => { mesh.visible = firstPersonView && cockpitVisible; });
  exteriorMirrorMeshes.forEach((mesh) => { mesh.visible = true; });
  renderer.render(scene, camera);
}
draw();

// ウィンドウサイズ変更時にカメラと描画領域の比率を更新します。
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (!document.getElementById('trailResultOverlay').hidden) {
    drawTrailResultMap();
    drawSpeedChart();
  }
});
  }
}

new Game().start();
