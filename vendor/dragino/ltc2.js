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

      decode.Node_type = 'LTC2';
      decode.Ext = bytes[2] & 0x0f;
      decode.BatV = (((bytes[0] << 8) | bytes[1]) & 0x3fff) / 1000; // V

      if (decode.Ext == 0x01 || decode.Ext == 0x02) {
        var scale = decode.Ext == 0x02 ? 10 : 100;
        var digits = decode.Ext == 0x02 ? 1 : 2; // °C

        // 0x8001 in a temperature slot means no probe is connected
        if (bytes[3] == 0x80 && bytes[4] == 0x01) decode.Temp_Channel1 = 'NULL';
        else decode.Temp_Channel1 = parseFloat(((((bytes[3] << 24) >> 16) | bytes[4]) / scale).toFixed(digits));

        if (bytes[5] == 0x80 && bytes[6] == 0x01) decode.Temp_Channel2 = 'NULL';
        else decode.Temp_Channel2 = parseFloat(((((bytes[5] << 24) >> 16) | bytes[6]) / scale).toFixed(digits));
      } else if (decode.Ext == 0x03) {
        decode.Res_Channel1 = parseFloat((((bytes[3] << 8) | bytes[4]) / 100).toFixed(2)); // ohm
        decode.Res_Channel2 = parseFloat((((bytes[5] << 8) | bytes[6]) / 100).toFixed(2)); // ohm
      }

      decode.Systimestamp = ((bytes[7] << 24) | (bytes[8] << 16) | (bytes[9] << 8) | bytes[10]) >>> 0;
      return { data: decode };
    }

    default:
      return { errors: ['Unsupported fPort: ' + port] };
  }
}
