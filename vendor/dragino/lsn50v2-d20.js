function decodeUplink(input) {
  var bytes = input.bytes;
  var port = input.fPort;
  var decode = {};

  switch (port) {
    // Uplink
    case 2: {
      if (bytes.length != 11) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      var mode = (bytes[6] & 0x7c) >> 2;

      if (mode == 3) {
        decode.Work_mode = 'DS18B20';
        decode.Node_type = 'LSN50v2-D20';
        decode.BatV = ((bytes[0] << 8) | bytes[1]) / 1000; // V
        decode.ALARM_status = bytes[6] & 0x01 ? 'TRUE' : 'FALSE';

        if (bytes[2] == 0x7f && bytes[3] == 0xff) decode.Temp_Red = 'NULL';
        else decode.Temp_Red = parseFloat(((((bytes[2] << 24) >> 16) | bytes[3]) / 10).toFixed(1)); // °C
      } else if (mode == 31) {
        decode.Work_mode = 'ALARM';
        decode.Temp_Red_MIN = (bytes[4] << 24) >> 24; // °C
        decode.Temp_Red_MAX = (bytes[5] << 24) >> 24; // °C
      } else {
        return { errors: ['unknown data frame'] };
      }

      return { data: decode };
    }

    default:
      return { errors: ['Unsupported fPort: ' + port] };
  }
}
