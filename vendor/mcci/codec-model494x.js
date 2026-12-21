/*

Module:  codec-model494x.js

Function:
    LoRaWAN payload codec for the MCCI Model 4940 family (Models
    4940-4943), written to the LoRa Alliance payload codec API
    (TS013-1.0.0): decodeUplink(), encodeDownlink(), decodeDownlink().
    ES5 in strict mode, so that any TS013 host can run it.

Copyright and License:
    Copyright (C) 2026 MCCI Corporation.
    See accompanying LICENSE file.

Author:
    Terry Moore, MCCI Corporation	October 2026

*/

"use strict";

var GPS_TIME_MINIMUM = 315360000;
var MODES = ["config", "install", "operate"];
var CHANNELS = ["vibration", "light", "current"];
var VALUES_PER_SAMPLE = [2, 1, 1];      // vibration: INT1 fraction, peak
var COMMANDS = { 1: "getIdentity", 2: "setMode", 3: "reset", 4: "rejoin",
                 5: "getDeviceParams", 6: "setDeviceParams",
                 7: "getChannelParams", 8: "setChannelParams",
                 9: "getOperatingFlags", 10: "setOperatingFlags",
                 11: "identify" };
var STATUS = ["success", "busy", "unknownCode", "wrongLength", "badArgument", "notAllowed", "failed", "replyLost"];

// sizes of the parameter blocks, and the block after the channel block
// for each channel: vibration 13, light none, current 2.
var DEVICE_BLOCK = 8, CHANNEL_BLOCK = 10, VIBRATION_BLOCK = 13, CURRENT_BLOCK = 2;
var EXTRA_BLOCK = [VIBRATION_BLOCK, 0, CURRENT_BLOCK];
var FULL_SCALE_G = [2, 4, 8, 16];
var WAKE_DURATIONS = [0, 1, 2, 3, 7, 11, 15];
var TICKS_PER_SECOND = 16;              // the event tick: 1/16 s

// levels (sample values and thresholds): L = round(8 x log2(x / x_min));
// 255 means no valid reading. x_min for light is 1 count at gain 96 and
// 400 ms, normalized to gain 1 and 100 ms: 100 / (96 x 400).
var LEVEL_INVALID = 255;
var LIGHT_X_MIN = 100 / (96 * 400);
var CURRENT_X_MIN = 1;
var PEAK_X_MIN_MG = 1 / 16;

// Catena-Arduino-Platform operating flags (CatenaBase.h, OPERATING_FLAGS)
// by bit number; the 494x firmware uses only fUnattended.
var OPERATING_FLAG_BITS = [[0, "unattended"], [1, "manufacturingTest"], [16, "confirmedUplink"],
                           [17, "disableDeepSleep"], [18, "quickLightSleep"], [19, "deepSleepTest"]];
var OPERATING_FLAG_UNATTENDED = 1;

/* identity fields, in order, with their sizes; fragment k holds fields
   FRAGMENTS[k][0] up to FRAGMENTS[k][1] - 1. */
var IDENTITY = [
    ["model", 2, "u"], ["hwRev", 1, "u"], ["firmwareVersion", 4, "v"], ["protocolVersion", 4, "v"],
    ["mode", 1, "mode"], ["channelMask", 1, "mask"], ["resetReason", 1, "u"], ["bootCount", 4, "u"],
    ["paramSetId", 2, "u"], ["bootloaderVersion", 4, "v"], ["lmicVersion", 4, "v"],
    ["platformVersion", 4, "v"], ["bspVersion", 4, "v"], ["buildId", 4, "hex"], ["sysEui", 8, "hex"]
];
var FRAGMENTS = [[0, 4], [4, 9], [9, 11], [11, 13], [13, 14], [14, 15]];

function uint(bytes, i, n) {
    var v = 0;
    for (var k = 0; k < n; ++k)
        v = v * 256 + bytes[i + k];
    return v;
}

function word(bytes, i) {
    return uint(bytes, i, 2);
}

function hex(bytes, i, n) {
    var s = "";
    for (var k = 0; k < n; ++k)
        s += (bytes[i + k] < 16 ? "0" : "") + bytes[i + k].toString(16);
    return s;
}

function version(bytes, i) {
    var s = bytes[i] + "." + bytes[i + 1] + "." + bytes[i + 2];
    if (bytes[i + 3] !== 0)
        s += "-pre" + bytes[i + 3];
    return s;
}

function modeName(v) {
    return v < MODES.length ? MODES[v] : "unknown";
}

function channelName(c) {
    return CHANNELS[c] || ("channel" + c);
}

function time(bytes, i) {
    var t = uint(bytes, i, 4);
    return { seconds: t, scale: t >= GPS_TIME_MINIMUM ? "gps" : "boot" };
}

// four significant digits: a level step is 9%, so more digits mean nothing.
function round4(x) {
    return Number(x.toPrecision(4));
}

// the quantity a level stands for, or null for "no valid reading".
function fromLevel(level, xMin) {
    return level === LEVEL_INVALID ? null : round4(xMin * Math.pow(2, level / 8));
}

function setField(data, field, bytes, i) {
    var name = field[0], n = field[1], type = field[2];
    if (type === "u")
        data[name] = uint(bytes, i, n);
    else if (type === "v")
        data[name] = version(bytes, i);
    else if (type === "hex")
        data[name] = hex(bytes, i, n);
    else if (type === "mode")
        data[name] = modeName(bytes[i]);
    else if (type === "mask") {
        data.channelMask = bytes[i];
        data.channels = [];
        for (var c = 0; c < CHANNELS.length; ++c)
            if (bytes[i] & (1 << c))
                data.channels.push(CHANNELS[c]);
    }
}

/* decode identity fields first..last-1 from bytes; returns null if short. */
function identityFields(data, bytes, first, last) {
    var i = 0, f;
    for (f = first; f < last; ++f) {
        if (i + IDENTITY[f][1] > bytes.length)
            return null;
        setField(data, IDENTITY[f], bytes, i);
        i += IDENTITY[f][1];
    }
    return data;
}

function decodeIdentity(bytes) {
    return identityFields({ message: "identity" }, bytes, 0, IDENTITY.length);
}

function decodeIdentityFragment(bytes, k) {
    if (k >= FRAGMENTS.length)
        return null;
    return identityFields({ message: "identity", fragment: k }, bytes, FRAGMENTS[k][0], FRAGMENTS[k][1]);
}

function decodeStatus(bytes) {
    if (bytes.length < 9)
        return null;
    var data = {
        message: "status",
        mode: modeName(bytes[0] & 3),
        flags: bytes[0] >> 2,
        bootCountLow: bytes[1],
        paramSetId: word(bytes, 2),
        time: time(bytes, 4),
        batteryMillivolts: 2700 + 10 * bytes[8]
    };
    // I2C1, I2C2 recoveries since boot, at most 255; older firmware
    // sends 9 bytes, without them.
    if (bytes.length >= 11)
        data.i2cRecoveries = [bytes[9], bytes[10]];
    return data;
}

/****************************************************************************\
|
|   Parameter blocks. Each decoder
|   writes its fields into data. A reply fragment holds part of a block,
|   so the blocks are decoded in the pieces the fragments carry.
|
\****************************************************************************/

// device block: Te, Th in seconds; sample interval in 100 ms units; Ti.
function decodeTeTh(bytes, i, data) {
    data.teSeconds = word(bytes, i);
    data.thSeconds = word(bytes, i + 2);
}

function decodeIntervalTi(bytes, i, data) {
    data.sampleIntervalMs = word(bytes, i) * 100;
    data.tiSeconds = word(bytes, i + 2);
}

function decodeDeviceBlock(bytes, i, data) {
    decodeTeTh(bytes, i, data);
    decodeIntervalTi(bytes, i + 4, data);
}

// channel block bytes 0-4: enable, sample period, on_level, off_level.
function decodeChannelHead(bytes, i, data) {
    data.enabled = bytes[i] !== 0;
    data.samplePeriodMs = word(bytes, i + 1) * 100;
    data.onLevel = bytes[i + 3];
    data.offLevel = bytes[i + 4];
}

// channel block bytes 5-9: min_dwell, max_events, window.
function decodeChannelTail(bytes, i, data) {
    data.minDwellSeconds = word(bytes, i) / TICKS_PER_SECOND;
    data.maxEvents = bytes[i + 2];
    data.windowSeconds = word(bytes, i + 3);
}

// vibration block bytes 0-6: ODR, full scale, wake threshold, wake
// duration, sleep duration.
function decodeVibrationHead(bytes, i, data) {
    data.odrCode = bytes[i];
    data.fullScaleG = bytes[i + 1] < FULL_SCALE_G.length ? FULL_SCALE_G[bytes[i + 1]] : null;
    data.wakeThresholdMg = word(bytes, i + 2);
    data.wakeDurationSamples = bytes[i + 4];
    data.sleepSeconds = word(bytes, i + 5) / TICKS_PER_SECOND;
}

// vibration block bytes 7-12: tau, min_on, min_off.
function decodeVibrationTail(bytes, i, data) {
    data.tauSeconds = word(bytes, i) / TICKS_PER_SECOND;
    data.minOnSeconds = word(bytes, i + 2) / TICKS_PER_SECOND;
    data.minOffSeconds = word(bytes, i + 4) / TICKS_PER_SECOND;
}

function decodeCurrentBlock(bytes, i, data) {
    data.ctRatingAmperes = word(bytes, i);
}

// channel number at bytes[i], channel block, and the channel's extra
// block; false if bytes is too short for them, or the channel unknown.
function decodeChannelParams(bytes, i, data) {
    var c = bytes[i];
    if (c >= CHANNELS.length || bytes.length < i + 1 + CHANNEL_BLOCK + EXTRA_BLOCK[c])
        return false;
    data.channel = CHANNELS[c];
    decodeChannelHead(bytes, i + 1, data);
    decodeChannelTail(bytes, i + 6, data);
    if (c === 0) {
        decodeVibrationHead(bytes, i + 1 + CHANNEL_BLOCK, data);
        decodeVibrationTail(bytes, i + 1 + CHANNEL_BLOCK + 7, data);
    } else if (c === 2)
        decodeCurrentBlock(bytes, i + 1 + CHANNEL_BLOCK, data);
    return true;
}

/****************************************************************************\
|
|   Command replies (port 3; fragments on 48-63)
|
\****************************************************************************/

// a 4-byte operating-flags word: its value, each named bit, and the
// value of the bits without names.
function operatingFlags(bytes, i) {
    var v = uint(bytes, i, 4), named = 0, flags = { value: v };
    for (var k = 0; k < OPERATING_FLAG_BITS.length; ++k) {
        var bit = OPERATING_FLAG_BITS[k][0];
        flags[OPERATING_FLAG_BITS[k][1]] = ((v >>> bit) & 1) === 1;
        named |= 1 << bit;
    }
    flags.otherBits = (v & ~named) >>> 0;
    return flags;
}

// results of a successful 0x05 reply: whole, the ID and device block;
// fragment 0, the ID, Te, and Th; fragment 1, the interval and Ti.
function decodeDeviceParamsResults(bytes, fragment, data) {
    var n = bytes.length;
    if (fragment === undefined && n >= 5 + DEVICE_BLOCK) {
        data.paramSetId = word(bytes, 3);
        decodeDeviceBlock(bytes, 5, data);
        return true;
    }
    if (fragment === 0 && n >= 9) {
        data.paramSetId = word(bytes, 3);
        decodeTeTh(bytes, 5, data);
        return true;
    }
    if (fragment === 1 && n >= 7) {
        decodeIntervalTi(bytes, 3, data);
        return true;
    }
    return false;
}

// results of a successful 0x07 reply: whole, the ID, channel, channel
// block, and extra block. Fragments:
// 0, the ID, channel, and channel block bytes 0-4; 1, channel block bytes
// 5-9; 2, vibration block bytes 0-6 (10 bytes in all) or the current
// block (5), told apart by length; 3, vibration block bytes 7-12.
function decodeChannelParamsResults(bytes, fragment, data) {
    var n = bytes.length;
    if (fragment === undefined && n >= 6) {
        data.paramSetId = word(bytes, 3);
        return decodeChannelParams(bytes, 5, data);
    }
    if (fragment === 0 && n >= 11 && bytes[5] < CHANNELS.length) {
        data.paramSetId = word(bytes, 3);
        data.channel = CHANNELS[bytes[5]];
        decodeChannelHead(bytes, 6, data);
        return true;
    }
    if (fragment === 1 && n >= 8) {
        decodeChannelTail(bytes, 3, data);
        return true;
    }
    if (fragment === 2 && n >= 3 + 7) {
        data.channel = "vibration";
        decodeVibrationHead(bytes, 3, data);
        return true;
    }
    if (fragment === 2 && n >= 3 + CURRENT_BLOCK) {
        data.channel = "current";
        decodeCurrentBlock(bytes, 3, data);
        return true;
    }
    if (fragment === 3 && n >= 9) {
        data.channel = "vibration";
        decodeVibrationTail(bytes, 3, data);
        return true;
    }
    return false;
}

// results of a successful reply; false if they are not the expected ones.
function decodeResults(bytes, fragment, data) {
    var code = bytes[0];
    if (code === 2 && fragment === undefined) {
        data.mode = modeName(bytes[3]);
        return true;
    }
    if ((code === 6 || code === 8) && fragment === undefined && bytes.length >= 5) {
        data.paramSetId = word(bytes, 3);
        return true;
    }
    if (code === 9 && fragment === undefined && bytes.length >= 7) {
        data.operatingFlags = operatingFlags(bytes, 3);
        return true;
    }
    if (code === 10 && fragment === undefined && bytes.length >= 11) {
        data.oldOperatingFlags = operatingFlags(bytes, 3);
        data.operatingFlags = operatingFlags(bytes, 7);
        return true;
    }
    if (code === 5)
        return decodeDeviceParamsResults(bytes, fragment, data);
    if (code === 7)
        return decodeChannelParamsResults(bytes, fragment, data);
    return false;
}

function replyHeader(bytes, fragment) {
    var data = { message: "reply" };
    if (fragment !== undefined)
        data.fragment = fragment;
    data.code = bytes[0];
    data.command = COMMANDS[bytes[0]] || "unknown";
    data.tag = bytes[1];
    data.status = bytes[2] < STATUS.length ? STATUS[bytes[2]] : "unknown";
    return data;
}

function decodeReply(bytes, fragment) {
    if (bytes.length < 3)
        return null;
    var data = replyHeader(bytes, fragment);
    if (bytes.length === 3)
        return data;
    if (bytes[2] === 0 && decodeResults(bytes, fragment, data))
        return data;

    // results this codec does not know: the header, and the results as hex.
    data = replyHeader(bytes, fragment);
    data.results = hex(bytes, 3, bytes.length - 3);
    return data;
}

/****************************************************************************\
|
|   Samples and events
|
\****************************************************************************/

// one sample of channel c from bytes[i...] (sample values and levels).
function sampleValue(c, bytes, i) {
    if (c === 0)
        return {
            activePercent: bytes[i] === LEVEL_INVALID ? null : round4(bytes[i] * 100 / 254),
            peakLevel: bytes[i + 1],
            peakMg: fromLevel(bytes[i + 1], PEAK_X_MIN_MG)
        };
    if (c === 1)
        return { level: bytes[i], relativeIlluminance: fromLevel(bytes[i], LIGHT_X_MIN) };
    return { level: bytes[i], irmsCounts: fromLevel(bytes[i], CURRENT_X_MIN) };
}

function decodeSamples(bytes, channel, errors, dropped) {
    if (bytes.length < 4)
        return null;
    var k = VALUES_PER_SAMPLE[channel];
    if (k === undefined) {
        errors.push("no sample layout for channel " + channel);
        return null;
    }
    // check the length before decoding anything.
    if ((bytes.length - 4) % k !== 0) {
        errors.push("sample frame length after the time is not a multiple of " + k);
        return null;
    }
    var samples = [];
    for (var i = 4; i < bytes.length; i += k)
        samples.push(sampleValue(channel, bytes, i));
    var data = {
        message: "samples",
        channel: CHANNELS[channel],
        time: time(bytes, 0),
        samples: samples
    };
    if (dropped)
        data.dropped = true;
    return data;
}

function decodeEvents(bytes, channel, initialState, dropped) {
    if (bytes.length < 4)
        return null;
    var events = [], t = 0, state = initialState;
    for (var i = 4; i < bytes.length; ++i) {
        var newState = (bytes[i] & 0x80) !== 0;
        t += bytes[i] & 0x7F;
        events.push({ seconds: t / TICKS_PER_SECOND, state: newState, transition: newState !== state });
        state = newState;
    }
    var data = {
        message: "events",
        channel: channelName(channel),
        initialState: initialState,
        baseTime: time(bytes, 0),
        events: events
    };
    if (dropped)
        data.dropped = true;
    return data;
}

function decodeUplink(input) {
    var bytes = input.bytes, port = input.fPort, errors = [], data = null;

    if (port === 1)
        data = decodeIdentity(bytes);
    else if (port === 2)
        data = decodeStatus(bytes);
    else if (port === 3)
        data = decodeReply(bytes);
    else if (port >= 16 && port <= 31)
        data = decodeIdentityFragment(bytes, port - 16);
    else if (port >= 48 && port <= 63)
        data = decodeReply(bytes, port - 48);
    else if (port >= 64 && port <= 71)
        data = decodeSamples(bytes, port - 64, errors, false);
    else if (port >= 72 && port <= 79)
        data = decodeSamples(bytes, port - 72, errors, true);
    else if (port >= 80 && port <= 95)
        data = decodeEvents(bytes, (port - 80) >> 1, ((port - 80) & 1) === 1, false);
    else if (port >= 96 && port <= 111)
        data = decodeEvents(bytes, (port - 96) >> 1, ((port - 96) & 1) === 1, true);
    else
        return { errors: ["unknown port " + port] };

    if (errors.length > 0)
        return { errors: errors };
    if (data === null)
        return { errors: ["frame too short for port " + port] };
    return { data: data, warnings: [] };
}

/****************************************************************************\
|
|   Downlinks (port 3)
|
\****************************************************************************/

function isInt(v, lo, hi) {
    return typeof v === "number" && v % 1 === 0 && v >= lo && v <= hi;
}

// seconds in steps of 1/16 s, as the 2-byte tick count, or -1.
function ticks(seconds) {
    if (typeof seconds !== "number")
        return -1;
    var t = seconds * TICKS_PER_SECOND;
    return isInt(t, 0, 65535) ? t : -1;
}

// milliseconds in steps of 100 ms, at least 100, as the 2-byte count, or -1.
function hundredMs(ms) {
    if (typeof ms !== "number" || ms % 100 !== 0)
        return -1;
    return isInt(ms / 100, 1, 65535) ? ms / 100 : -1;
}

function push2(args, v) {
    args.push(v >> 8, v & 0xFF);
}

function push4(args, v) {
    args.push((v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF);
}

// arguments of 0x0A: mask and value, 0-4294967295 each; or, as a short
// form, unattended (true or false) alone, which is mask 1 and value 1 or
// 0. Returns an error message, or null.
function encodeOperatingFlags(d, args) {
    if (d.unattended !== undefined) {
        if (typeof d.unattended !== "boolean" || d.mask !== undefined || d.value !== undefined)
            return "give unattended (true or false) alone, or mask and value";
        push4(args, OPERATING_FLAG_UNATTENDED);
        push4(args, d.unattended ? OPERATING_FLAG_UNATTENDED : 0);
        return null;
    }
    if (!isInt(d.mask, 0, 4294967295) || !isInt(d.value, 0, 4294967295))
        return "mask and value must be 0-4294967295";
    push4(args, d.mask);
    push4(args, d.value);
    return null;
}

// arguments of 0x06; returns an error message, or null.
function encodeDeviceParams(d, args) {
    var te = d.teSeconds, th = d.thSeconds, ti = d.tiSeconds, interval = hundredMs(d.sampleIntervalMs);
    if (!isInt(te, 1, 65535) || !isInt(th, 1, 65535) || !isInt(ti, 1, 65535))
        return "teSeconds, thSeconds, and tiSeconds must be 1-65535";
    if (interval < 0)
        return "sampleIntervalMs must be a multiple of 100, 100-6553500";
    push2(args, te);
    push2(args, th);
    push2(args, interval);
    push2(args, ti);
    return null;
}

// true if code is a valid ODR code:
// bits 3-0 LIS2DUXS12 ODR[3:0] 1-11, bit 4 high-performance (ODR 4-11
// only), bits 6-5 bandwidth (0 in ultra-low-power; in low-power below
// 50 Hz only DS14035 Table 39's), bit 7 0.
function isValidOdrCode(code) {
    if (!isInt(code, 0, 127))
        return false;
    var odr = code & 0x0F, hp = (code & 0x10) !== 0, bw = (code >> 5) & 3;
    if (odr < 1 || odr > 11)
        return false;
    if (odr <= 3)
        return !hp && bw === 0;
    if (hp || odr >= 7)
        return true;
    if (odr === 4)
        return bw === 3;
    if (odr === 5)
        return bw >= 2;
    return bw >= 1;
}

// the vibration block; returns an error message, or null.
function encodeVibrationBlock(d, args) {
    var fs = FULL_SCALE_G.indexOf(d.fullScaleG);
    var sleep = ticks(d.sleepSeconds), tau = ticks(d.tauSeconds);
    var minOn = ticks(d.minOnSeconds), minOff = ticks(d.minOffSeconds);
    if (!isValidOdrCode(d.odrCode))
        return "odrCode is not a valid ODR code";
    if (fs < 0)
        return "fullScaleG must be one of " + FULL_SCALE_G.join(", ");
    if (!isInt(d.wakeThresholdMg, 0, 65535))
        return "wakeThresholdMg must be 0-65535";
    if (WAKE_DURATIONS.indexOf(d.wakeDurationSamples) < 0)
        return "wakeDurationSamples must be one of " + WAKE_DURATIONS.join(", ");
    if (sleep < 0 || tau < 0 || minOn < 0 || minOff < 0)
        return "sleepSeconds, tauSeconds, minOnSeconds, and minOffSeconds must be multiples of 1/16, 0-4095.9375";
    // the envelope needs hysteresis.
    if (tau === 0 || Math.exp(-minOn / tau) + Math.exp(-minOff / tau) >= 1)
        return "tauSeconds, minOnSeconds, and minOffSeconds give no hysteresis";
    args.push(d.odrCode, fs);
    push2(args, d.wakeThresholdMg);
    args.push(d.wakeDurationSamples);
    push2(args, sleep);
    push2(args, tau);
    push2(args, minOn);
    push2(args, minOff);
    return null;
}

// arguments of 0x08 after the channel number; returns an error message,
// or null.
function encodeChannelParams(c, d, args) {
    var period = hundredMs(d.samplePeriodMs), dwell = ticks(d.minDwellSeconds);
    if (typeof d.enabled !== "boolean")
        return "enabled must be true or false";
    if (period < 0)
        return "samplePeriodMs must be a multiple of 100, 100-6553500";
    if (!isInt(d.onLevel, 0, 255) || !isInt(d.offLevel, 0, 255) || d.offLevel > d.onLevel)
        return "onLevel and offLevel must be 0-255, and offLevel no more than onLevel";
    if (dwell < 0)
        return "minDwellSeconds must be a multiple of 1/16, 0-4095.9375";
    if (!isInt(d.maxEvents, 0, 255))
        return "maxEvents must be 0-255";
    if (!isInt(d.windowSeconds, 0, 65535))
        return "windowSeconds must be 0-65535";
    args.push(d.enabled ? 1 : 0);
    push2(args, period);
    args.push(d.onLevel, d.offLevel);
    push2(args, dwell);
    args.push(d.maxEvents);
    push2(args, d.windowSeconds);

    if (c === 0)
        return encodeVibrationBlock(d, args);
    if (c === 2) {
        if (!isInt(d.ctRatingAmperes, 0, 65535))
            return "ctRatingAmperes must be 0-65535";
        push2(args, d.ctRatingAmperes);
    }
    return null;
}

// 0x0B Identify: the LED pattern as 1-16 hex digits (8 bytes), then the
// duration in seconds (0: until changed).
function encodeIdentify(d, args) {
    if (typeof d.pattern !== "string" || !/^[0-9a-fA-F]{1,16}$/.test(d.pattern))
        return "pattern must be 1-16 hex digits";
    var seconds = d.durationSeconds === undefined ? 0 : d.durationSeconds;
    if (!isInt(seconds, 0, 65535))
        return "durationSeconds must be 0-65535";
    var p = d.pattern;
    while (p.length < 16)
        p = "0" + p;
    for (var k = 0; k < 16; k += 2)
        args.push(parseInt(p.substr(k, 2), 16));
    push2(args, seconds);
    return null;
}

function encodeDownlink(input) {
    var d = input.data || {};
    var code = null, args = [], error = null;
    for (var c in COMMANDS)
        if (COMMANDS[c] === d.command)
            code = Number(c);
    if (code === null)
        return { errors: ["unknown command " + d.command] };
    if (!isInt(d.tag, 1, 255))
        return { errors: ["tag must be 1-255"] };

    if (code === 2) {
        var m = MODES.indexOf(d.mode);
        if (m < 0)
            return { errors: ["mode must be one of " + MODES.join(", ")] };
        args.push(m);
    } else if (code === 3 || code === 4) {
        var delay = d.delaySeconds === undefined ? 0 : d.delaySeconds;
        if (!isInt(delay, 0, 255))
            return { errors: ["delaySeconds must be 0-255"] };
        args.push(delay);
    } else if (code === 6)
        error = encodeDeviceParams(d, args);
    else if (code === 10)
        error = encodeOperatingFlags(d, args);
    else if (code === 11)
        error = encodeIdentify(d, args);
    else if (code === 7 || code === 8) {
        var channel = CHANNELS.indexOf(d.channel);
        if (channel < 0)
            return { errors: ["channel must be one of " + CHANNELS.join(", ")] };
        args.push(channel);
        if (code === 8)
            error = encodeChannelParams(channel, d, args);
    }
    if (error !== null)
        return { errors: [error] };
    return { fPort: 3, bytes: [code, d.tag].concat(args), warnings: [] };
}

function decodeDownlink(input) {
    var bytes = input.bytes;
    if (input.fPort !== 3)
        return { errors: ["downlinks use port 3"] };
    if (bytes.length < 2)
        return { errors: ["command too short"] };
    var code = bytes[0], command = COMMANDS[code];
    if (!command)
        return { errors: ["unknown command code " + code] };
    var data = { command: command, tag: bytes[1] };
    var want = { 1: 2, 2: 3, 3: 3, 4: 3, 5: 2, 6: 2 + DEVICE_BLOCK, 7: 3, 8: 3 + CHANNEL_BLOCK, 9: 2, 10: 10, 11: 12 }[code];
    if ((code === 7 || code === 8) && bytes.length >= 3) {
        if (bytes[2] >= CHANNELS.length)
            return { errors: ["unknown channel " + bytes[2]] };
        if (code === 8)
            want += EXTRA_BLOCK[bytes[2]];
    }
    if (bytes.length !== want)
        return { errors: ["wrong length for " + command] };
    if (code === 2)
        data.mode = modeName(bytes[2]);
    else if (code === 3 || code === 4)
        data.delaySeconds = bytes[2];
    else if (code === 6)
        decodeDeviceBlock(bytes, 2, data);
    else if (code === 7)
        data.channel = CHANNELS[bytes[2]];
    else if (code === 8)
        decodeChannelParams(bytes, 2, data);
    else if (code === 10) {
        data.mask = uint(bytes, 2, 4);
        data.value = uint(bytes, 6, 4);
    }
    else if (code === 11) {
        data.pattern = hex(bytes, 2, 8);
        data.durationSeconds = word(bytes, 10);
    }
    return { data: data, warnings: [] };
}
