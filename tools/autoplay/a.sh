#!/bin/bash
# a.sh shot [n] | tap x y | swipe x1 y1 x2 y2 [ms] | key K | sleep s
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"; D="${WIZ_SHOTS:-$TEMP/wiz}"; mkdir -p "$D"
case $1 in
 shot) f="$D/${2:-cur}.png"; "$ADB" exec-out screencap -p > "$f"; python -c "from PIL import Image;import sys;i=Image.open(sys.argv[1]);i.resize((i.width*6//10,i.height*6//10)).save(sys.argv[1][:-4]+'_s.png')" "$f"; echo "${f%.png}_s.png";;
 ts) "$ADB" shell input tap $(( $2*10/6 )) $(( $3*10/6 ));;
 tap) "$ADB" shell input tap $2 $3;;
 swipe) "$ADB" shell input swipe $2 $3 $4 $5 ${6:-300};;
 key) "$ADB" shell input keyevent $2;;
 *) "$ADB" "$@";;
esac
