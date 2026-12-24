import { registerMap, use as register } from "echarts/core";
import { GeoComponent } from "echarts/components";
import land from "./land.json";

// Natural Earth 1:110m land, public domain, v5.1.2. No remote tiles or geocoding.
register(GeoComponent);
registerMap("earth", JSON.stringify(land));
