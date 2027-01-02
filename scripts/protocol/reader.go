package main

import (
	"encoding/binary"
	"fmt"
	"io"
	"math"
	"os"
)

type DeviceID byte
type TrackKey struct {
	TrackID  uint32
	Slot     TrackSlot
	Type     TrackType
	DeviceID DeviceID
}

var be = binary.BigEndian
var prolinkHeader = []byte("Qspt1WmJOL")

func main() {
	for {
		p := make([]byte, 292)
		if _, err := io.ReadFull(os.Stdin, p); err != nil {
			break
		}
		s, err := packetToStatus(p)
		if err != nil || s == nil {
			panic("status")
		}
		fmt.Println(s.PlayerID, s.TrackID, s.TrackDevice, byte(s.TrackSlot), byte(s.TrackType), byte(s.PlayState), s.IsOnAir, s.IsSync, s.IsMaster, int(math.Round(float64(s.TrackBPM)*100)), s.BeatInMeasure, s.Beat, s.PacketNum)
	}
}
