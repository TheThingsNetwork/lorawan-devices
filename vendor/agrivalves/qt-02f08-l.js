/**
 * QOTO LoRaWAN smart valve — payload decoder / encoder
 * Derived from "QOTO LoRaWAN Agreement Interface Document V2.54"
 *
 * Version 1.1 (2026-12-02)
 * TTN submission build (2026-12-24): removed top-level 'use strict' so the
 * TTN submit wizard exposes decodeUplink. QOTO naming retained.
 *   v1.1  Flow conversion corrected: litres = counts / 11.83.
 *         v1.0 multiplied instead, which over-reported flow by about 140x
 *         (11.83 squared). The constant is now called FLOW_COUNTS_PER_LITRE so
 *         the direction is obvious at the call site.
 *
 * Frame layout (verified against all worked examples in the document):
 *
 *   offset 0     1 byte   frame header        0xFE
 *   offset 1     1 byte   protocol number     0xFA = downlink, 0xFB = uplink
 *   offset 2     2 bytes  data length (BE)    number of bytes in the data field
 *   offset 4     n bytes  data field
 *   offset 4+n   2 bytes  CRC16-Modbus, little-endian,
 *                         covering everything from the protocol number to the
 *                         end of the data field
 *
 * No Buffer / Node API is used, so the same file runs in ChirpStack, The Things
 * Stack, Node-RED, or a browser.
 *
 * ---------------------------------------------------------------------------
 * CALIBRATION — two values must be confirmed against a real device.
 * Both are exposed as module-level constants so they can be changed in one place.
 * ---------------------------------------------------------------------------
 */


/* ------------------------------------------------------------------ constants */

var FRAME_HEADER = 0xfe;
var PROTO_DOWN = 0xfa;
var PROTO_UP = 0xfb;

var CMD = {
  A4: 0xa4, // downlink: open / close to a given angle
  A2: 0xa2, // downlink: open to a given angle for a given duration
  A0: 0xa0, // downlink: pressure control
  B4: 0xb4, // uplink:   status reported when the valve angle changes
  B3: 0xb3, // uplink:   periodic status
  B0: 0xb0  // uplink:   heartbeat
};

// Flow: litres = raw counter / 11.83. The counter is DIVIDED, never multiplied.
// 11.83 is the meter's programmed pulse weight expressed as counts per litre,
// so it is a configuration value, not a hardware constant: calibrate it against
// a known volume before the litres are trusted.
var FLOW_COUNTS_PER_LITRE = 11.83;

// Document text says "Unit: 100 Pa" for pressure.
// Calibrate against a reference gauge or the app readout before relying on it.
var PRESSURE_PA_PER_COUNT = 100;

// "Time String: HHmm" — set to true if the device actually sends packed BCD
// (e.g. 0x1845 for 18:45) instead of a plain number (0x0735 for 18:45).
var UPLINK_TIME_IS_BCD = false;

var CHARGING = { 0xc0: 'fast', 0x80: 'slow', 0x40: 'none' };

/* -------------------------------------------------------------- byte helpers */

function u16(b, i) {
  return ((b[i] << 8) | b[i + 1]) >>> 0;
}

function u32(b, i) {
  return (((b[i] << 24) >>> 24) * 0x1000000) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
}

function toBytes(input) {
  if (typeof input === 'string') {
    var s = input.replace(/[^0-9a-fA-F]/g, '');
    var out = [];
    for (var i = 0; i < s.length; i += 2) out.push(parseInt(s.substr(i, 2), 16));
    return out;
  }
  return Array.prototype.slice.call(input);
}

function toHex(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i++) {
    var h = (bytes[i] & 0xff).toString(16).toUpperCase();
    s += (h.length < 2 ? '0' + h : h);
  }
  return s;
}

function crc16Modbus(bytes) {
  var crc = 0xffff;
  for (var i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] & 0xff;
    for (var j = 0; j < 8; j++) {
      crc = (crc & 1) ? ((crc >>> 1) ^ 0xa001) : (crc >>> 1);
    }
  }
  return crc & 0xffff;
}

/* ----------------------------------------------------------- frame assembly */

function buildFrame(protocolNumber, data) {
  var len = data.length;
  var body = [protocolNumber & 0xff, (len >> 8) & 0xff, len & 0xff].concat(data);
  var crc = crc16Modbus(body); // covers protocol number .. end of data
  return [FRAME_HEADER].concat(body, [crc & 0xff, (crc >> 8) & 0xff]);
}

function serialToBytes(serial) {
  return [
    (serial / 0x100000000) & 0xff,
    (serial / 0x1000000) & 0xff,
    (serial / 0x10000) & 0xff,
    (serial / 0x100) & 0xff,
    serial & 0xff
  ];
}

function missionToBytes(m) {
  return [(m >>> 24) & 0xff, (m >>> 16) & 0xff, (m >>> 8) & 0xff, m & 0xff];
}

function angleByteFor(anglePercent, valveType, direction) {
  var a = Math.max(0, Math.min(100, Math.round(anglePercent))) & 0x7f;
  if (valveType === 1) return (direction === 'A' ? 0x80 : 0x00) | a; // bit7 selects direction
  return a;
}

/* ------------------------------------------------------------------ decoding */

function parseFault(code) {
  return {
    insufficientFlow: !!(code & 0x01), // bit0 — "Insufficient Flow in Pipe"
    valveStall: !!(code & 0x20)        // bit5 — "Valve Stall"
  };
}

function parseTime(raw) {
  var h, m;
  if (UPLINK_TIME_IS_BCD) {
    h = ((raw >> 12) & 0x0f) * 10 + ((raw >> 8) & 0x0f);
    m = ((raw >> 4) & 0x0f) * 10 + (raw & 0x0f);
  } else {
    h = Math.floor(raw / 100);
    m = raw % 100;
  }
  return (h > 23 || m > 59) ? null : h + ':' + (m < 10 ? '0' + m : m);
}

/**
 * Decode one uplink frame.
 * @param {Uint8Array|number[]|string} input  raw bytes, or a hex string
 * @returns {{frame, data, warnings, errors}}
 */
function decode(input) {
  var b = toBytes(input);
  var warnings = [];
  var errors = [];
  var result = { frame: null, data: null, warnings: warnings, errors: errors };

  if (b.length < 6) {
    errors.push('frame too short (' + b.length + ' bytes)');
    return result;
  }
  if (b[0] !== FRAME_HEADER) {
    errors.push('bad frame header 0x' + toHex([b[0]]));
    return result;
  }

  var protocol = b[1];
  if (protocol !== PROTO_UP) {
    errors.push('not an uplink frame (protocol 0x' + toHex([protocol]) + ', expected 0xFB)');
    return result;
  }

  var len = u16(b, 2);
  var expected = 4 + len + 2;
  if (b.length !== expected) {
    errors.push('length mismatch: header says ' + len + ' data bytes, frame has ' + (b.length - 6));
    return result;
  }

  var crcCalc = crc16Modbus(b.slice(1, b.length - 2));
  var crcRx = (b[b.length - 2] | (b[b.length - 1] << 8)) >>> 0;
  if (crcCalc !== crcRx) {
    warnings.push('CRC mismatch (calculated 0x' + crcCalc.toString(16).toUpperCase() +
      ', received 0x' + crcRx.toString(16).toUpperCase() + ')');
  }

  var d = b.slice(4, 4 + len);
  var cmd = d[0];
  result.frame = {
    protocolNumber: protocol,
    dataLength: len,
    crcOk: crcCalc === crcRx
  };

  if (cmd === CMD.B3) {
    if (len !== 20) { errors.push('B3 expects 20 data bytes, got ' + len); return result; }
    var flowB3 = u32(d, 10);
    var pB3 = u16(d, 16);
    var tB3 = u16(d, 18);
    result.data = {
      cmd: 'B3',
      missionNumber: u32(d, 1),
      taskType: d[5],
      anglePercent: d[6] & 0x7f,
      directionBit: (d[6] >> 7) & 1,          // 3-way valve only: 1 = A, 0 = B
      irrigationMethod: d[7],
      durationMinutes: u16(d, 8),
      flowRaw: flowB3,
      flowLiters: flowB3 / FLOW_COUNTS_PER_LITRE,
      charging: CHARGING[d[14]] || 'unknown',
      fault: parseFault(d[15]),
      pressureRaw: pB3,
      pressurePa: pB3 * PRESSURE_PA_PER_COUNT,
      uplinkTimeRaw: tB3,
      uplinkTime: parseTime(tB3)
    };
  } else if (cmd === CMD.B4) {
    if (len !== 21) { errors.push('B4 expects 21 data bytes, got ' + len); return result; }
    var flowB4 = u32(d, 10);
    var pB4 = u16(d, 19);
    var tB4 = u16(d, 17);
    result.data = {
      cmd: 'B4',
      missionNumber: u32(d, 1),
      taskType: d[5],
      anglePercent: d[6] & 0x7f,
      directionBit: (d[6] >> 7) & 1,
      irrigationMethod: d[7],
      durationMinutes: u16(d, 8),
      flowRaw: flowB4,
      flowLiters: flowB4 / FLOW_COUNTS_PER_LITRE,
      charging: CHARGING[d[14]] || 'unknown',
      fault: parseFault(d[15]),
      taskCompletionPercent: d[16],
      // NOTE: in B4 the time comes BEFORE the pressure — the reverse of B3.
      uplinkTimeRaw: tB4,
      uplinkTime: parseTime(tB4),
      pressureRaw: pB4,
      pressurePa: pB4 * PRESSURE_PA_PER_COUNT
    };
  } else if (cmd === CMD.B0) {
    if (len !== 6) { errors.push('B0 expects 6 data bytes, got ' + len); return result; }
    result.data = {
      cmd: 'B0',
      anglePercent: d[1] & 0x7f,
      directionBit: (d[1] >> 7) & 1,
      batteryPercent: d[2],
      signalStrength: d[3],
      charging: CHARGING[d[4]] || 'unknown',
      fault: parseFault(d[5])
    };
  } else {
    warnings.push('unknown command 0x' + toHex([cmd]));
  }

  return result;
}

/* ------------------------------------------------------------------ encoding */

/**
 * A4 — open / close to a given angle. (data field = 13 bytes)
 * @param {{serial:number, missionNumber?:number, valveType?:0|1,
 *          anglePercent?:number, direction?:"A"|"B"}} o
 */
function encodeA4(o) {
  var valveType = o.valveType === undefined ? 0 : o.valveType;
  var data = serialToBytes(o.serial || 0)
    .concat([CMD.A4])
    .concat(missionToBytes(o.missionNumber || 0))
    .concat([
      0x01, // task type, fixed for A4
      valveType & 0xff,
      angleByteFor(o.anglePercent === undefined ? 100 : o.anglePercent, valveType, o.direction || 'A')
    ]);
  return buildFrame(PROTO_DOWN, data);
}

/**
 * A2 — open to a given angle for a given duration, then close automatically.
 * (data field = 18 bytes)
 * @param {{serial:number, missionNumber?:number, valveType?:0|1,
 *          anglePercent?:number, direction?:"A"|"B",
 *          durationSeconds:number, irrigationMode?:number}} o
 */
function encodeA2(o) {
  var valveType = o.valveType === undefined ? 0 : o.valveType;
  var dur = Math.max(0, Math.round(o.durationSeconds || 0));
  var data = serialToBytes(o.serial || 0)
    .concat([CMD.A2])
    .concat(missionToBytes(o.missionNumber || 0))
    .concat([
      0x03, // task type, fixed for A2
      valveType & 0xff,
      o.irrigationMode === undefined ? 0x00 : o.irrigationMode & 0xff
    ])
    .concat([(dur >>> 24) & 0xff, (dur >>> 16) & 0xff, (dur >>> 8) & 0xff, dur & 0xff])
    .concat([angleByteFor(o.anglePercent === undefined ? 100 : o.anglePercent, valveType, o.direction || 'A')]);
  return buildFrame(PROTO_DOWN, data);
}

/**
 * A0 — pressure control: hold a target pressure by trimming the angle,
 * then close after the duration expires. (data field = 20 bytes)
 * @param {{serial:number, missionNumber?:number, taskStatus?:number,
 *          anglePercent?:number, direction?:"A"|"B", irrigationMode?:number,
 *          durationSeconds:number, targetPressurePa:number, valveType?:0|1}} o
 */
function encodeA0(o) {
  var valveType = o.valveType === undefined ? 0 : o.valveType;
  var dur = Math.max(0, Math.round(o.durationSeconds || 0));
  var press = Math.max(0, Math.round((o.targetPressurePa || 0) / PRESSURE_PA_PER_COUNT));
  var data = serialToBytes(o.serial || 0)
    .concat([CMD.A0])
    .concat(missionToBytes(o.missionNumber || 0))
    .concat([
      0x0f, // task type, fixed for A0
      o.taskStatus === undefined ? 0x00 : o.taskStatus & 0xff, // 0x00 start, 0x01 in progress, 0x02 end
      angleByteFor(o.anglePercent === undefined ? 100 : o.anglePercent, valveType, o.direction || 'A'),
      o.irrigationMode === undefined ? 0x00 : o.irrigationMode & 0xff
    ])
    .concat([(dur >>> 24) & 0xff, (dur >>> 16) & 0xff, (dur >>> 8) & 0xff, dur & 0xff])
    .concat([(press >> 8) & 0xff, press & 0xff]);
  return buildFrame(PROTO_DOWN, data);
}

/**
 * Status / heartbeat query frames. Note that these use a different code byte
 * from the uplink command itself (nibbles swapped): B4 -> 0x4B, B3 -> 0x3B,
 * B0 -> 0x0B. The data field is always 8 bytes: 5 zero bytes (serial), the
 * query code, then two zero bytes. Verified against the document examples.
 */
function encodeStatusQuery(which) {
  var code = which === CMD.B3 ? 0x3b : 0x4b;
  // The documented query frames carry a fixed 0x03 in the 5th data byte.
  return buildFrame(PROTO_DOWN, [0, 0, 0, 0, 0x03, code, 0x00, 0x00]);
}

/** Ask the device to send a heartbeat. */
function encodeHeartbeatQuery() {
  return buildFrame(PROTO_DOWN, [0, 0, 0, 0, 0x03, 0x0b, 0x00, 0x00]);
}

/* ------------------------------------------------- platform adapter wrappers */

/** ChirpStack v3 / The Things Stack v3 */
function Decode(fPort, bytes) {
  return decode(bytes).data;
}

/** ChirpStack v4 */
function decodeUplink(input) {
  var r = decode(input.bytes);
  return { data: r.data, warnings: r.warnings, errors: r.errors };
}

/** ChirpStack v4 downlink encoder */
function encodeDownlink(input) {
  return { bytes: input.bytes };
}

/* -------------------------------------------------------------------- export */

var QOTO = {
  decode: decode,
  encodeA4: encodeA4,
  encodeA2: encodeA2,
  encodeA0: encodeA0,
  encodeStatusQuery: encodeStatusQuery,
  encodeHeartbeatQuery: encodeHeartbeatQuery,
  Decode: Decode,
  decodeUplink: decodeUplink,
  toHex: toHex,
  crc16Modbus: crc16Modbus,
  constants: {
    FRAME_HEADER: FRAME_HEADER,
    PROTO_DOWN: PROTO_DOWN,
    PROTO_UP: PROTO_UP,
    FLOW_COUNTS_PER_LITRE: FLOW_COUNTS_PER_LITRE,
    PRESSURE_PA_PER_COUNT: PRESSURE_PA_PER_COUNT,
    UPLINK_TIME_IS_BCD: UPLINK_TIME_IS_BCD
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = QOTO;
if (typeof globalThis !== 'undefined') globalThis.QOTO = QOTO;
