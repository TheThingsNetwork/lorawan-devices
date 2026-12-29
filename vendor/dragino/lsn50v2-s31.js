function decodeUplink(input) {
  var bytes = input.bytes;
  var port = input.fPort;

  switch (port) {
    case 2: {
      if (bytes.length != 11) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      var mode = (bytes[6] & 0x7c) >> 2;
      if (mode != 0 && mode != 31) {
        return { errors: ['unknown data frame'] };
      }

      var data = { Node_type: 'LSN50-S31' };

      if (mode == 0) {
        data.BatV = ((bytes[0] << 8) | bytes[1]) / 1000;
        data.ALARM_status = bytes[6] & 0x01 ? 'TRUE' : 'FALSE';
        data.Work_mode = 'IIC';
        data.TempC_SHT = parseFloat(((((bytes[7] << 24) >> 16) | bytes[8]) / 10).toFixed(2));
        data.Hum_SHT = parseFloat((((bytes[9] << 8) | bytes[10]) / 10).toFixed(1));
      } else if (mode == 31) {
        data.Work_mode = 'ALARM';
        data.SHTEMP_MIN = (bytes[7] << 24) >> 24;
        data.SHTEMP_MAX = (bytes[8] << 24) >> 24;
        data.SHHUM_MIN = bytes[9];
        data.SHHUM_MAX = bytes[10];
      }

      return { data: data };
    }
    default:
      return { errors: ['Unsupported fPort: ' + port] };
  }
}

function normalizeUplink(input) {
  var data = {};
  var air = {};

  if (input.data.TempC_SHT) {
    air.temperature = input.data.TempC_SHT;
  }

  if (input.data.Hum_SHT) {
    air.relativeHumidity = input.data.Hum_SHT;
  }

  if (Object.keys(air).length > 0) {
    data.air = air;
  }

  if (input.data.BatV) {
    data.battery = input.data.BatV;
  }

  return { data: data };
}
