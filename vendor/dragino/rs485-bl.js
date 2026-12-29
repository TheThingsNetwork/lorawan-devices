function decodeUplink(input) {
  var bytes = input.bytes;
  var port = input.fPort;
  var decode = {};

  switch (port) {
    // Uplink header; the AT+EXT payload after the header is not decoded
    case 2: {
      if (bytes.length < 3) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      decode.Node_type = 'RS485-BL';
      decode.EXTI_Trigger = bytes[0] & 0x80 ? 'TRUE' : 'FALSE';
      decode.BatV = (((bytes[0] << 8) | bytes[1]) & 0x7fff) / 1000; // V
      decode.Payver = bytes[2];
      return { data: decode };
    }

    // Device information
    case 5: {
      if (bytes.length != 7) {
        return { errors: ['Invalid Payload Length: ' + bytes.length] };
      }

      if (bytes[0] == 0x01) decode.FREQUENCY_BAND = 'EU868';
      else if (bytes[0] == 0x02) decode.FREQUENCY_BAND = 'US915';
      else if (bytes[0] == 0x03) decode.FREQUENCY_BAND = 'IN865';
      else if (bytes[0] == 0x04) decode.FREQUENCY_BAND = 'AU915';
      else if (bytes[0] == 0x05) decode.FREQUENCY_BAND = 'KZ865';
      else if (bytes[0] == 0x06) decode.FREQUENCY_BAND = 'RU864';
      else if (bytes[0] == 0x07) decode.FREQUENCY_BAND = 'AS923';
      else if (bytes[0] == 0x08) decode.FREQUENCY_BAND = 'AS923_1';
      else if (bytes[0] == 0x09) decode.FREQUENCY_BAND = 'AS923_2';
      else if (bytes[0] == 0x0a) decode.FREQUENCY_BAND = 'AS923_3';
      else if (bytes[0] == 0x0b) decode.FREQUENCY_BAND = 'CN470';
      else if (bytes[0] == 0x0c) decode.FREQUENCY_BAND = 'EU433';
      else if (bytes[0] == 0x0d) decode.FREQUENCY_BAND = 'KR920';
      else if (bytes[0] == 0x0e) decode.FREQUENCY_BAND = 'MA869';
      else if (bytes[0] == 0x0f) decode.FREQUENCY_BAND = 'AS923_4';

      if (bytes[1] == 0xff) decode.SUB_BAND = 'NULL';
      else decode.SUB_BAND = bytes[1];

      decode.FIRMWARE_VERSION = (bytes[2] & 0x0f) + '.' + ((bytes[3] >> 4) & 0x0f) + '.' + (bytes[3] & 0x0f);
      decode.TDC_sec = (bytes[4] << 16) | (bytes[5] << 8) | bytes[6]; // s
      return { data: decode };
    }

    default:
      return { errors: ['Unsupported fPort: ' + port] };
  }
}
