#!/bin/bash
# a.sh burst PREFIX [N] (fast full-res shots, for damage numbers) | shot [n] | tap x y | swipe x1 y1 x2 y2 [ms] | key K | sleep s
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"; D="${WIZ_SHOTS:-$TEMP/wiz}"; mkdir -p "$D"
case $1 in
 shot) f="$D/${2:-cur}.png"; "$ADB" exec-out screencap -p > "$f"; python -c "from PIL import Image;import sys;i=Image.open(sys.argv[1]);i.resize((i.width*6//10,i.height*6//10)).save(sys.argv[1][:-4]+'_s.png')" "$f"; echo "${f%.png}_s.png";;
 ts) "$ADB" shell input tap $(( $2*10/6 )) $(( $3*10/6 ));;
 burst) for i in $(seq 1 ${3:-8}); do "$ADB" exec-out screencap -p > "$D/${2:-b}_$i.png"; done; echo "$D/${2:-b}_1..${3:-8}.png";;
 # rec PREFIX [SECS] [X Y]: record the screen (optionally tapping X Y full-res once recording starts) -> $D/PREFIX.mp4 + 10fps frames PREFIX_NNN.png
 rec) export MSYS_NO_PATHCONV=1; "$ADB" shell screenrecord --time-limit ${3:-10} /sdcard/wizrec.mp4 & sleep 0.8; [ -n "$4" ] && "$ADB" shell input tap $4 $5; wait
      "$ADB" pull -q /sdcard/wizrec.mp4 "$D/$2.mp4" >/dev/null && rm -f "$D/$2"_[0-9]*.png && ffmpeg -loglevel error -y -i "$D/$2.mp4" -vf fps=10 "$D/$2_%03d.png" && echo "$D/$2_*.png ($(ls "$D" | grep -c "^$2_[0-9]"))";;
 tap) "$ADB" shell input tap $2 $3;;
 swipe) "$ADB" shell input swipe $2 $3 $4 $5 ${6:-300};;
 key) "$ADB" shell input keyevent $2;;
 *) "$ADB" "$@";;
esac
