function decodeUplink(input) {
  if (input.fPort == 15)
  {

    if ((input.bytes.length == 24) || (input.bytes.length == 25)) // normal uplink for device HW 1.2 and HW 1.5
    {
      var v_rssi = byteArrayToSignedLong(input.bytes, 0);
      var v_snr = byteArrayToSignedLong(input.bytes, 4);
      var v_msg_received = byteArrayToLong(input.bytes, 8);
      var v_msg_send = byteArrayToLong(input.bytes, 12);
      var v_red = input.bytes[16];
      var v_blue = input.bytes[17];
      var v_green = input.bytes[18];
      var v_ontime = input.bytes[19];
      var v_offtime = input.bytes[20];
      var v_sw = input.bytes[21];
      var v_hw = input.bytes[22];
      var v_adrstate = input.bytes[23];

      if (input.bytes.length == 24)
      {
        return {
          data: {
            RSSI: v_rssi,
            SNR: v_snr,
            messages_received: v_msg_received,
            messages_send: v_msg_send,
            lastcolor_red: v_red,
            lastcolor_blue: v_blue,
            lastcolor_green: v_green,
            lastcolor_ontime: v_ontime,
            lastcolor_offtime: v_offtime,
            sw_rev: v_sw,
            hw_rev: v_hw,
            adr_state: v_adrstate
          },
          warnings: [],
          errors: []
        };
    }
    else 
    {
      return {
        data: {
          RSSI: v_rssi,
          SNR: v_snr,
          messages_received: v_msg_received,
          messages_send: v_msg_send,
          lastcolor_red: v_red,
          lastcolor_blue: v_blue,
          lastcolor_green: v_green,
          lastcolor_ontime: v_ontime,
          lastcolor_offtime: v_offtime,
          sw_rev: v_sw,
          hw_rev: v_hw,
          adr_state: v_adrstate,
          high_brightness_mode: input.bytes[24]
        },
        warnings: [],
        errors: []
      };
    }
    }
   else if ((input.bytes.length == 19) || (input.bytes.length == 20)) // normal uploink fpor HW 40
    { 
      var g_msg_received = byteArrayToLong(input.bytes, 0);
      var g_msg_send = byteArrayToLong(input.bytes, 4);
      var g_red = input.bytes[8];
      var g_blue = input.bytes[9];
      var g_green = input.bytes[10];
      var g_ontime = input.bytes[11];
      var g_offtime = input.bytes[12];
      var g_sw = input.bytes[13];
      var g_hw = input.bytes[14];
      var g_soundno = input.bytes[15];
      var g_soundvolume = input.bytes[16];
      var g_duration = input.bytes[17];
      var g_high_brightness = input.bytes[18];

      if (input.bytes.length == 19)
      {
        return { 
          data: { 
            messages_received: g_msg_received,
            messages_send: g_msg_send,
            lastcolor_red: g_red,
            lastcolor_blue: g_blue,
            lastcolor_green: g_green,
            lastcolor_ontime: g_ontime,
            lastcolor_offtime: g_offtime,
            sw_rev: g_sw,
            hw_rev: g_hw,
            sound_no: g_soundno, 
            sound_volume: g_soundvolume, 
            sound_duration: g_duration, 
            high_brightness_mode:  g_high_brightness
          }, 
          warnings: [], 
          errors: [] 
        }; 
      } 
      else
        { 
        return { 
          data: { 
           messages_received: g_msg_received,
            messages_send: g_msg_send,
            lastcolor_red: g_red,
            lastcolor_blue: g_blue,
            lastcolor_green: g_green,
            lastcolor_ontime: g_ontime,
            lastcolor_offtime: g_offtime,
            sw_rev: g_sw,
            hw_rev: g_hw,
            sound_no: g_soundno, 
            sound_volume: g_soundvolume, 
            sound_duration: g_duration, 
            high_brightness_mode:  g_high_brightness,
            controlbyte: input.bytes[19]
          }, 
          warnings: [], 
          errors: [] 
        }; 
      } 
    }
    else if (input.bytes.length == 10) // small message, in case datarate does not allow standard uplink message size
    {
        return {
            data: {
              messages_send: byteArrayToLong(input.bytes, 0),
              lastcolor_red: input.bytes[4],
              lastcolor_blue: input.bytes[5],
              lastcolor_green: input.bytes[6],
              lastcolor_ontime: input.bytes[7],
              lastcolor_offtime: input.bytes[8],
              high_brightness_mode: input.bytes[9]
            },
            warnings: [],
            errors: []
          };    
    }
    else
    {
      return {
        data: {
        bytes: input.bytes,
        },
      warnings: [ "Message not decoded. See documentation." ],
      errors: []
      };
    }
  }
   else
    {
      return {
        data: {
          bytes: input.bytes,
        },
      warnings: [ "fPort not 15, no busylight state information" ],
      errors: []
      };
    }
}


function byteArrayToLong (/*byte[]*/byteArray, /*int position in array*/from) // returns uint
{
    return (byteArray[from] | 
    (byteArray[from+1] << 8) | 
    (byteArray[from+2] << 16) | 
    (byteArray[from+3] << 24)) >>> 0;
}

function byteArrayToSignedLong (/*byte[]*/byteArray, /*int position in array*/from) // returns uint
{
    return (byteArray[from] | 
    (byteArray[from+1] << 8) | 
    (byteArray[from+2] << 16) | 
    (byteArray[from+3] << 24));
}

function encodeDownlink(input) 
{
  var errors = [];
  if (!input.data.hasOwnProperty("red"))
  {
    errors.push("red value is not set");
  }
  if (!input.data.hasOwnProperty("blue"))
  {
    errors.push("blue value is not set");
  }
  if (!input.data.hasOwnProperty("green"))
  {
    errors.push("green value is not set");
  }
  if (!input.data.hasOwnProperty("ontime"))
  {
    errors.push("ontime value is not set");
  }
  if (!input.data.hasOwnProperty("offtime"))
  {
    errors.push("offtime value is not set");
  }
  if (errors.length === 0)
  {
    if ((input.data.red < 0 ) || (input.data.red > 255))
    {
      errors.push("red value is out of range (0..255)");
    }
    if ((input.data.blue < 0 ) || (input.data.blue > 255))
    {
      errors.push("blue value is out of range (0..255)");
    }
    if ((input.data.green < 0 ) || (input.data.green > 255))
    {
      errors.push("green value is out of range (0..255)");
    }
    if ((input.data.ontime < 0 ) || (input.data.ontime > 255))
    {
      errors.push("ontime value is out of range (0..255)");
    }
    if ((input.data.offtime < 0 ) || (input.data.offtime > 255))
    {
      errors.push("offtime value is out of range (0..255)");
    }
  }

  if (errors.length > 0)
  {
    return {
      warnings: [],
      errors: errors
    };

  }

  if (input.data.hasOwnProperty("immediate_uplink"))  // All HW versions 6-byte command (without sound)
  {
    if ((input.data.immediate_uplink < 0) || (input.data.immediate_uplink > 1))
    {
      return {
        warnings: [],
        errors: [ "immediate_uplink value is out of range (0..1)" ]
      };
    }
    if (input.data.hasOwnProperty("sound_duration"))
    {
      if ((input.data.sound_duration < 0) || (input.data.sound_duration > 255))
      {
        return {
          warnings: [],
          errors: [ "sound_duration value is out of range (0..255)" ]
        };
      }
      if (!input.data.hasOwnProperty("revert_last_payload"))
      {
        return {
          warnings: [],
          errors: [ "revert_last_payload value missing" ]
        };
      }
      if ((input.data.revert_last_payload < 0) || (input.data.revert_last_payload > 1))
      {
        return {
          warnings: [],
          errors: [ "revert_last_payload value is out of range (0..1)" ]
        };
      }
      if (!input.data.hasOwnProperty("time_unit"))
      {
        return {
          warnings: [],
          errors: [ "time_unit value missing" ]
        };
      }
      if ((input.data.time_unit < 0) || (input.data.time_unit > 3))
      {
        return {
          warnings: [],
          errors: [ "time_unit value is out of range (0..3)" ]
        };
      }
      
      var controlbyte = input.data.immediate_uplink + (input.data.revert_last_payload << 1) + (input.data.time_unit << 4);
      

      return {
        bytes:[(input.data.red & 0x00FF), (input.data.blue & 0x00FF), (input.data.green & 0x00FF), (input.data.ontime & 0x00FF), 
        (input.data.offtime & 0x00FF), 0x00, 0x00, (input.data.sound_duration & 0x00FF), controlbyte], 
        fPort: 15,
        warnings: [],
        errors: []
      };


    }
    else // immediate uplink, but no duration
    {
      return {
        bytes: [(input.data.red & 0x00FF), (input.data.blue & 0x00FF), (input.data.green & 0x00FF), (input.data.ontime & 0x00FF), 
          (input.data.offtime & 0x00FF), input.data.immediate_uplink & 0x00FF ], 
        fPort: 15,
          warnings: [],
          errors: []
        };
    }
  }
  else // All HW versions 5-byte command (without sound)
  {
    return {
      bytes:[(input.data.red & 0x00FF), (input.data.blue & 0x00FF), (input.data.green & 0x00FF), (input.data.ontime & 0x00FF), 
      (input.data.offtime & 0x00FF)], 
      fPort: 15,
      warnings: [],
      errors: []
    };
  } 
}

function decodeDownlink(input) {
if (input.bytes.length == 5)
  {  
    return {
      data: {
        red: input.bytes[0],
        green: input.bytes[2],
        blue: input.bytes[1],
        ontime: input.bytes[3],
        offtime: input.bytes[4]
      },
      warnings: [],
      errors: []
    };
  }
else if (input.bytes.length == 6)
  {  
  return {
    data: {
      red: input.bytes[0],
      green: input.bytes[2],
      blue: input.bytes[1],
      ontime: input.bytes[3],
      offtime: input.bytes[4],
      immediate_uplink: input.bytes[5]
    },
    warnings: [],
    errors: []
    };
  }
  else if (input.bytes.length == 8) // For Gamma model without return mode
  {
    return {
      data: {
      red: input.bytes[0],
      green: input.bytes[2],
      blue: input.bytes[1],
      ontime: input.bytes[3],
      offtime: input.bytes[4],
      sound_no: input.bytes[5],
      sound_volume: input.bytes[6],
      sound_duration: input.bytes[7]
      },
      warnings: [],
      errors: []

    };
  }
   else if (input.bytes.length == 9) // All models with return mode, sound no and volume settings are ignored on Omega models
  {
    return {
      data: {
        red: input.bytes[0],
        green: input.bytes[2],
        blue: input.bytes[1],
        ontime: input.bytes[3],
        offtime: input.bytes[4],
        sound_no: input.bytes[5],
        sound_volume: input.bytes[6],
        sound_duration: input.bytes[7],
        immediate_uplink: ((input.bytes[8] & 0x01) == 0x01),
        revert_last_payload: ((input.bytes[8] & 0x02) == 0x02),
        time_unit: (input.bytes[8] & 0x30) >> 4
      },
      warnings: [],
      errors: []

    };
  }
  else
  {
    return {
      data: {
        bytes: input.bytes,
        },
      warnings: [ "Unknown downlink length, check Busylight documentation." ],
      errors: []
    };
  }
}

