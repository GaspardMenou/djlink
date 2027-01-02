// The harness stages a digest-checked parser alongside this adapter.
const parse = require('./parser.cjs').parseCdjStatus;
const data = require('node:fs').readFileSync(0);
for (let offset = 0; offset < data.length; offset += 292) {
  const s = parse(data.subarray(offset, offset + 292));
  console.log(s.deviceId, s.trackId, s.trackDeviceId, s.trackSlot, s.trackType, s.playState,
    s.isOnAir, s.isSync, s.isMaster, s.trackBpm == null ? null : Math.round(s.trackBpm * 100),
    s.beatInMeasure, s.beat, s.packetNum);
}
