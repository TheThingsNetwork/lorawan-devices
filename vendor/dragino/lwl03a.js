function getzf(c_num) {
  if (parseInt(c_num) < 10) c_num = '0' + c_num;
  return c_num;
}

// The device reports a Unix timestamp, rendered in local time like the official decoder
function getMyDate(str) {
  var c_Date;
  if (str > 9999999999) {
    c_Date = new Date(parseInt(str));
  } else {
    c_Date = new Date(parseInt(str) * 1000);
  }
  var c_Year = c_Date.getFullYear(),
    c_Month = c_Date.getMonth() + 1,
    c_Day = c_Date.getDate(),
    c_Hour = c_Date.getHours(),
    c_Min = c_Date.getMinutes(),
    c_Sen = c_Date.getSeconds();
  return c_Year + '-' + getzf(c_Month) + '-' + getzf(c_Day) + ' ' + getzf(c_Hour) + ':' + getzf(c_Min) + ':' + getzf(c_Sen);
}

function datalogEntry(i, bytes) {
  var alarm = bytes[i] & 0x02 ? 'TRUE' : 'FALSE';
  var leak = bytes[i] & 0x01 ? 'LEAK' : 'NO LEAK';
  var times = ((bytes[1 + i] << 16) | (bytes[2 + i] << 8) | bytes[3 + i]).toString(10);
  var duration = ((bytes[4 + i] << 16) | (bytes[5 + i] << 8) | bytes[6 + i]).toString(10);
  var time = getMyDate(((bytes[7 + i] << 24) | (bytes[8 + i] << 16) | (bytes[9 + i] << 8) | bytes[10 + i]) >>> 0);
  return '[' + alarm + ',' + leak + ',' + times + ',' + duration + ',' + time + '],';
}

function decodeUplink(input) {
  var bytes = input.bytes;
  var port = input.fPort;
  var decode = {};

  switch (port) {
    // Normal uplink
    case 2: {
      if (bytes.length != 11) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      decode.Node_type = 'LWL03A';
      decode.TDC_flag = bytes[0] & 0x04 ? 'YES' : 'NO';
      decode.ALARM = bytes[0] & 0x02 ? 'TRUE' : 'FALSE';
      decode.WATER_LEAK_STATUS = bytes[0] & 0x01 ? 'LEAK' : 'NO LEAK';
      decode.WATER_LEAK_TIMES = (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
      decode.LAST_WATER_LEAK_DURATION = (bytes[4] << 16) | (bytes[5] << 8) | bytes[6]; // s
      decode.TIME = getMyDate(((bytes[7] << 24) | (bytes[8] << 16) | (bytes[9] << 8) | bytes[10]) >>> 0);
      return { data: decode };
    }

    // Datalog, 11 bytes per record
    case 3: {
      if (bytes.length == 0 || bytes.length % 11 != 0) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      var datalog = '';
      for (var i = 0; i < bytes.length; i += 11) {
        datalog += datalogEntry(i, bytes);
      }

      decode.Node_type = 'LWL03A';
      decode.DATALOG = datalog;
      return { data: decode };
    }

    // Alarm settings
    case 4: {
      if (bytes.length != 8) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      decode.Node_type = 'LWL03A';
      decode.TDC = (bytes[0] << 16) | (bytes[1] << 8) | bytes[2]; // s
      decode.DISALARM = bytes[3] & 0x01;
      decode.KEEP_STATUS = bytes[4] & 0x01;
      decode.KEEP_TIME = (bytes[5] << 8) | bytes[6]; // s
      decode.LEAK_ALARM_TIME = bytes[7]; // s
      return { data: decode };
    }

    // Device information
    case 5: {
      if (bytes.length != 7) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      if (bytes[0] == 0x14) decode.SENSOR_MODEL = 'LWL03A';

      if (bytes[3] == 0x01) decode.FREQUENCY_BAND = 'EU868';
      else if (bytes[3] == 0x02) decode.FREQUENCY_BAND = 'US915';
      else if (bytes[3] == 0x03) decode.FREQUENCY_BAND = 'IN865';
      else if (bytes[3] == 0x04) decode.FREQUENCY_BAND = 'AU915';
      else if (bytes[3] == 0x05) decode.FREQUENCY_BAND = 'KZ865';
      else if (bytes[3] == 0x06) decode.FREQUENCY_BAND = 'RU864';
      else if (bytes[3] == 0x07) decode.FREQUENCY_BAND = 'AS923';
      else if (bytes[3] == 0x08) decode.FREQUENCY_BAND = 'AS923_1';
      else if (bytes[3] == 0x09) decode.FREQUENCY_BAND = 'AS923_2';
      else if (bytes[3] == 0x0a) decode.FREQUENCY_BAND = 'AS923_3';
      else if (bytes[3] == 0x0b) decode.FREQUENCY_BAND = 'CN470';
      else if (bytes[3] == 0x0c) decode.FREQUENCY_BAND = 'EU433';
      else if (bytes[3] == 0x0d) decode.FREQUENCY_BAND = 'KR920';
      else if (bytes[3] == 0x0e) decode.FREQUENCY_BAND = 'MA869';
      else if (bytes[3] == 0x0f) decode.FREQUENCY_BAND = 'AS923_4';

      if (bytes[4] == 0xff) decode.SUB_BAND = 'NULL';
      else decode.SUB_BAND = bytes[4];

      decode.FIRMWARE_VERSION = (bytes[1] & 0x0f) + '.' + ((bytes[2] >> 4) & 0x0f) + '.' + (bytes[2] & 0x0f);
      decode.BAT = (((bytes[5] << 8) | bytes[6]) & 0x3fff) / 1000; // V
      return { data: decode };
    }

    default:
      return { errors: ['Unsupported fPort: ' + port] };
  }
}
