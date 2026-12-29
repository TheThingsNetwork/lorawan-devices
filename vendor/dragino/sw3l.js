function datalog(i, bytes) {
  var aa = bytes[0 + i] & 0x02 ? 'TRUE' : 'FALSE';
  var bb = (bytes[0 + i] & 0xfc) >> 2;
  var cc = bytes[1 + i];
  var dd = ((bytes[3 + i] << 24) | (bytes[4 + i] << 16) | (bytes[5 + i] << 8) | bytes[6 + i]) >>> 0;
  var ee;
  if (bb == 0x03) ee = (dd / 12).toFixed(1);
  else if (bb == 0x02) ee = (dd / 64).toFixed(1);
  else if (bb == 0x01) ee = (dd / 390).toFixed(1);
  else ee = (dd / 450).toFixed(1);

  var ff = getMyDate((((bytes[7 + i] << 24) | (bytes[8 + i] << 16) | (bytes[9 + i] << 8) | bytes[10 + i]) >>> 0).toString(10));
  var string = '[' + aa + ',' + bb + ',' + cc + ',' + dd + ',' + ee + ',' + ff + ']' + ',';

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
  var port = input.fPort;
  var bytes = input.bytes;
  var data = {};
  switch (input.fPort) {
    case 2:
      {
        if (bytes.length != 11) {
          return { errors: ['Invalid Payload Length: ' + bytes.length] };
        }

        var flag = (bytes[0] & 0xfc) >> 2;
        data.MOD = bytes[5];
        data.Calculate_flag = flag;
        data.Alarm = bytes[0] & 0x02 ? 'TRUE' : 'FALSE';
        data.Node_type = 'SW3L';

        if (flag == 3) data.Water_flow_value = parseFloat(((((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0) / 12).toFixed(1));
        else if (flag == 2) data.Water_flow_value = parseFloat(((((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0) / 64).toFixed(1));
        else if (flag == 1) data.Water_flow_value = parseFloat(((((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0) / 390).toFixed(1));
        else data.Water_flow_value = parseFloat(((((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0) / 450).toFixed(1));

        if (bytes[5] == 0x01) data.Last_pulse = ((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0;
        else data.Total_pulse = ((bytes[1] << 24) | (bytes[2] << 16) | (bytes[3] << 8) | bytes[4]) >>> 0;

        data.Data_time = getMyDate((((bytes[7] << 24) | (bytes[8] << 16) | (bytes[9] << 8) | bytes[10]) >>> 0).toString(10));
      }
      return {
        data: data,
      };

    case 3:
      {
        if (bytes.length == 0 || bytes.length % 11 != 0) {
          return { errors: ['Invalid Payload Length: ' + bytes.length] };
        }

        data.Node_type = 'SW3L';
        for (var i = 0; i < bytes.length; i = i + 11) {
          var da = datalog(i, bytes);
          if (i == '0') data.DATALOG = da;
          else data.DATALOG += da;
        }
      }
      return {
        data: data,
      };

    case 4:
      {
        if (bytes.length < 7) {
          return { errors: ['Invalid Payload Length: ' + bytes.length] };
        }

        data.TDC = (bytes[0] << 16) | (bytes[1] << 8) | bytes[2];
        data.Stop_Timer = bytes[4];
        data.Alarm_Timer = (bytes[5] << 8) | bytes[6];
        data.Node_type = 'SW3L';
      }
      return {
        data: data,
      };

    case 5:
      {
        if (bytes.length != 7) {
          return { errors: ['Invalid Payload Length: ' + bytes.length] };
        }

        if (bytes[0] == 0x11) data.SENSOR_MODEL = 'SW3L';

        if (bytes[4] == 0xff) data.SUB_BAND = 'NULL';
        else data.SUB_BAND = bytes[4];

        if (bytes[3] == 0x01) data.FREQUENCY_BAND = 'EU868';
        else if (bytes[3] == 0x02) data.FREQUENCY_BAND = 'US915';
        else if (bytes[3] == 0x03) data.FREQUENCY_BAND = 'IN865';
        else if (bytes[3] == 0x04) data.FREQUENCY_BAND = 'AU915';
        else if (bytes[3] == 0x05) data.FREQUENCY_BAND = 'KZ865';
        else if (bytes[3] == 0x06) data.FREQUENCY_BAND = 'RU864';
        else if (bytes[3] == 0x07) data.FREQUENCY_BAND = 'AS923';
        else if (bytes[3] == 0x08) data.FREQUENCY_BAND = 'AS923_1';
        else if (bytes[3] == 0x09) data.FREQUENCY_BAND = 'AS923_2';
        else if (bytes[3] == 0x0a) data.FREQUENCY_BAND = 'AS923_3';
        else if (bytes[3] == 0x0b) data.FREQUENCY_BAND = 'CN470';
        else if (bytes[3] == 0x0c) data.FREQUENCY_BAND = 'EU433';
        else if (bytes[3] == 0x0d) data.FREQUENCY_BAND = 'KR920';
        else if (bytes[3] == 0x0e) data.FREQUENCY_BAND = 'MA869';

        data.FIRMWARE_VERSION = (bytes[1] & 0x0f) + '.' + ((bytes[2] >> 4) & 0x0f) + '.' + (bytes[2] & 0x0f);
        data.BAT = ((bytes[5] << 8) | bytes[6]) / 1000;
      }
      return {
        data: data,
      };

    default:
      return {
        errors: ['Unsupported fPort: ' + port],
      };
  }
}
