// 山道の中心線、道路に沿った座標変換を管理します。
class Road {
  constructor({ THREE, roadHalfWidth, roadHalfLength, roadSurfaceY, roadCurveAmplitude, roadCurveFrequency, roadCurveOrigin }) {
    Object.assign(this, { THREE, roadHalfWidth, roadHalfLength, roadSurfaceY, roadCurveAmplitude, roadCurveFrequency, roadCurveOrigin });
  }
  centerX(z) { return this.roadCurveAmplitude * Math.sin((z - this.roadCurveOrigin) * this.roadCurveFrequency); }
  slopeX(z) { return this.roadCurveAmplitude * this.roadCurveFrequency * Math.cos((z - this.roadCurveOrigin) * this.roadCurveFrequency); }
  yaw(z) { return Math.atan2(this.slopeX(z), 1); }
  forwardYaw(z) { return Math.atan2(-this.slopeX(z), -1); }
  sidePoint(z, lateralOffset, heightAboveRoad = 0) {
    const slope = this.slopeX(z);
    const scale = Math.sqrt(1 + slope * slope);
    return new this.THREE.Vector3(this.centerX(z) + lateralOffset / scale, this.roadSurfaceY + heightAboveRoad, z - lateralOffset * slope / scale);
  }
  coordinates(x, z) {
    let alongZ = z;
    for (let iteration = 0; iteration < 4; iteration++) {
      const slope = this.slopeX(alongZ);
      alongZ += ((x - this.centerX(alongZ)) * slope - (alongZ - z)) / (1 + slope * slope);
    }
    const slope = this.slopeX(alongZ);
    const scale = Math.sqrt(1 + slope * slope);
    const sideX = 1 / scale;
    const sideZ = -slope / scale;
    const lateral = (x - this.centerX(alongZ)) * sideX + (z - alongZ) * sideZ;
    return { alongZ, lateral, slope, scale, sideX, sideZ };
  }
}
