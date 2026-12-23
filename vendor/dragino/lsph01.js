function decodeUplink(input) {
  var bytes = input.bytes;
  var port = input.fPort;
  var decode = {};

  // Message type: 0x01 normal uplink, 0x02 configure info, 0x03 calibration
  switch (port) {
    // Normal uplink
    case 2: {
      if (bytes.length != 11) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }
      if (bytes[10] != 0x01) {
        return { errors: ['unknown data frame'] };
      }

      decode.Node_type = 'LSPH01';
      decode.Bat = (((bytes[0] << 8) | bytes[1]) & 0x3fff) / 1000; // V
      decode.TempC_DS18B20 = parseFloat(((((bytes[2] << 24) >> 16) | bytes[3]) / 10).toFixed(2)); // °C
      decode.PH1_SOIL = parseFloat((((bytes[4] << 8) | bytes[5]) / 100).toFixed(2)); // pH
      decode.TEMP_SOIL = parseFloat(((((bytes[6] << 24) >> 16) | bytes[7]) / 10).toFixed(2)); // °C
      decode.Interrupt_flag = bytes[8];
      decode.Message_type = bytes[10];
      return { data: decode };
    }

    case 5: {
      if (bytes.length != 11) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      if (bytes[10] == 0x02) {
        var freq_band;
        if (bytes[1] == 0x01) freq_band = 'EU868';
        else if (bytes[1] == 0x02) freq_band = 'US915';
        else if (bytes[1] == 0x03) freq_band = 'IN865';
        else if (bytes[1] == 0x04) freq_band = 'AU915';
        else if (bytes[1] == 0x05) freq_band = 'KZ865';
        else if (bytes[1] == 0x06) freq_band = 'RU864';
        else if (bytes[1] == 0x07) freq_band = 'AS923';
        else if (bytes[1] == 0x08) freq_band = 'AS923_1';
        else if (bytes[1] == 0x09) freq_band = 'AS923_2';
        else if (bytes[1] == 0x0a) freq_band = 'AS923_3';
        else if (bytes[1] == 0x0b) freq_band = 'CN470';
        else if (bytes[1] == 0x0c) freq_band = 'EU433';
        else if (bytes[1] == 0x0d) freq_band = 'KR920';
        else if (bytes[1] == 0x0e) freq_band = 'MA869';
        else if (bytes[1] == 0x0f) freq_band = 'AS923_4';
        else freq_band = 'NULL';

        decode.Node_type = 'LSPH01';
        decode.Software_Type = bytes[0];
        decode.FREQUENCY_BAND = freq_band;
        decode.SUB_BAND = bytes[2];
        decode.FIRMWARE_VERSION = (bytes[3] & 0x0f) + '.' + ((bytes[4] >> 4) & 0x0f) + '.' + (bytes[4] & 0x0f);
        decode.SENSOR_TYPE = bytes[5];
        return { data: decode };
      }

      if (bytes[10] == 0x03) {
        decode.Node_type = 'LSPH01';
        decode.PH4_CAL = bytes[0];
        decode.PH6_86_CAL = bytes[1];
        decode.PH9_18_CAL = bytes[2];
        decode.Message_type = bytes[10];
        return { data: decode };
      }

      return { errors: ['unknown data frame'] };
    }

    default:
      return { errors: ['Unsupported fPort: ' + port] };
  }
}
