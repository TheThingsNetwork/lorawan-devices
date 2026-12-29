function datalog(i, bytes) {
  var aa = parseFloat(((((bytes[3 + i] << 24) >> 16) | bytes[4 + i]) / 10).toFixed(1));
  var bb = parseFloat((((bytes[5 + i] << 8) | bytes[6 + i]) / 10).toFixed(1));
  var cc = getMyDate(((bytes[7 + i] << 24) | (bytes[8 + i] << 16) | (bytes[9 + i] << 8) | bytes[10 + i]) >>> 0);
  var string = '[' + aa + ',' + bb + ',' + cc + ']' + ',';

  return string;
}

function getzf(c_num) {
  if (parseInt(c_num) < 10) c_num = '0' + c_num;

  return c_num;
}

function getMyDate(str) {
  var c_Date;
  if (str > 9999999999) c_Date = new Date(parseInt(str));
  else c_Date = new Date(parseInt(str) * 1000);

  var c_Year = c_Date.getFullYear(),
    c_Month = c_Date.getMonth() + 1,
    c_Day = c_Date.getDate(),
    c_Hour = c_Date.getHours(),
    c_Min = c_Date.getMinutes(),
    c_Sen = c_Date.getSeconds();
  var c_Time = c_Year + '-' + getzf(c_Month) + '-' + getzf(c_Day) + ' ' + getzf(c_Hour) + ':' + getzf(c_Min) + ':' + getzf(c_Sen);

  return c_Time;
}

function decodeUplink(input) {
  var bytes = input.bytes;
  var port = input.fPort;

  switch (port) {
    case 2: {
      if (bytes.length != 11) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      var mode = (bytes[6] & 0x7c) >> 2;
      var decode = { Node_type: 'LSN50-S31' };

      if (mode == 0) {
        decode.BatV = ((bytes[0] << 8) | bytes[1]) / 1000;
        decode.ALARM_status = bytes[6] & 0x01 ? 'TRUE' : 'FALSE';
        decode.TempC_SHT31 = parseFloat(((((bytes[7] << 24) >> 16) | bytes[8]) / 10).toFixed(1));
        decode.Hum_SHT31 = parseFloat((((bytes[9] << 8) | bytes[10]) / 10).toFixed(1));
        decode.Data_time = getMyDate(((bytes[2] << 24) | (bytes[3] << 16) | (bytes[4] << 8) | bytes[5]) >>> 0);
      } else if (mode == 31) {
        decode.SHTEMP_MIN = (bytes[7] << 24) >> 24;
        decode.SHTEMP_MAX = (bytes[8] << 24) >> 24;
        decode.SHHUM_MIN = bytes[9];
        decode.SHHUM_MAX = bytes[10];
      } else {
        return { errors: ['unknown data frame'] };
      }

      return { data: decode };
    }
    case 3: {
      if (bytes.length == 0 || bytes.length % 11 != 0) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      var data_sum = '';
      for (var i = 0; i < bytes.length; i = i + 11) {
        data_sum += datalog(i, bytes);
      }

      return {
        data: {
          Node_type: 'LSN50-S31',
          DATALOG: data_sum,
        },
      };
    }
    case 5: {
      if (bytes.length != 7) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      var freq_bands = {
        0x01: 'EU868',
        0x02: 'US915',
        0x03: 'IN865',
        0x04: 'AU915',
        0x05: 'KZ865',
        0x06: 'RU864',
        0x07: 'AS923',
        0x08: 'AS923_1',
        0x09: 'AS923_2',
        0x0a: 'AS923_3',
        0x0f: 'AS923_4',
        0x0b: 'CN470',
        0x0c: 'EU433',
        0x0d: 'KR920',
        0x0e: 'MA869',
      };
      var freq_band = freq_bands[bytes[0]];
      var sub_band = bytes[1] == 0xff ? 'NULL' : bytes[1];
      var firm_ver = (bytes[2] & 0x0f) + '.' + ((bytes[3] >> 4) & 0x0f) + '.' + (bytes[3] & 0x0f);
      var tdc_time = (bytes[4] << 16) | (bytes[5] << 8) | bytes[6];

      return {
        data: {
          FIRMWARE_VERSION: firm_ver,
          FREQUENCY_BAND: freq_band,
          SUB_BAND: sub_band,
          TDC_sec: tdc_time,
        },
      };
    }
    default:
      return { errors: ['Unsupported fPort: ' + port] };
  }
}
