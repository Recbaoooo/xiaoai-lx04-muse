from __future__ import annotations

import datetime as dt
import json
import logging
import os
import re
import subprocess
import threading
import time
from typing import Any

import httpx

log = logging.getLogger("lx04-collectors")

# Default neutral city coordinates (Beijing)
CITY_NAME = "北京"
CITY_LAT = 39.9042
CITY_LON = 116.4074
TIMEZONE = "Asia/Shanghai"

DEFAULT_HOMELAB_SERVICES: list[dict[str, Any]] = [
    {"label": "Muse", "unit": "musegadget.service", "scope": "system", "require_socket": "/run/musegadget/musegadget.sock"},
    {"label": "Voice", "unit": "lx04-muse-voice.service", "scope": "system"},
]

DEFAULT_NETWORK_CFG: dict[str, Any] = {
    "router_ssh_host": "",
    "router_wan_iface": "pppoe-wan",
    "router_lan_bridge": "br-lan",
    "router_label": "路由器",
    "ping_targets": ["223.5.5.5", "114.114.114.114"],
}

# Standard full table slice starting at year 2020 (bit 16: leap month days 30/29, bits 15..4: months 1..12, bits 3..0: leap month)
_LUNAR_ANCHOR_YEAR = 2020
_LUNAR_ANCHOR_DATE = dt.date(2020, 1, 25)  # 2020年正月初一
_LUNAR_DATA = [
    0x07954,  # 2020 (leap 4)
    0x06AA0,  # 2021
    0x0AD50,  # 2022
    0x05B52,  # 2023 (leap 2)
    0x04B60,  # 2024
    0x0A6E6,  # 2025 (leap 6)
    0x0A4E0,  # 2026
    0x0D260,  # 2027
    0x0EA65,  # 2028 (leap 5)
    0x0D530,  # 2029
    0x05AA0,  # 2030
    0x076A3,  # 2031 (leap 3)
    0x096D0,  # 2032
]
_LUNAR_MONTHS = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"]
_LUNAR_DAYS = [
    "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
    "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
    "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十",
]
_WEEKDAYS = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"]

WMO_MAP = {
    0: ("晴", "sun"),
    1: ("大部晴", "sun"),
    2: ("多云", "partly"),
    3: ("阴", "cloud"),
    45: ("雾", "fog"),
    48: ("雾凇", "fog"),
    51: ("毛毛雨", "rain"),
    53: ("小雨", "rain"),
    55: ("中雨", "rain"),
    56: ("冻雨", "snow"),
    57: ("冻雨", "snow"),
    61: ("小雨", "rain"),
    63: ("中雨", "rain"),
    65: ("大雨", "rain"),
    66: ("冻雨", "snow"),
    67: ("冻雨", "snow"),
    71: ("小雪", "snow"),
    73: ("中雪", "snow"),
    75: ("大雪", "snow"),
    77: ("雪粒", "snow"),
    80: ("阵雨", "rain"),
    81: ("强阵雨", "rain"),
    82: ("暴雨", "rain"),
    85: ("阵雪", "snow"),
    86: ("强阵雪", "snow"),
    95: ("雷阵雨", "storm"),
    96: ("雷雨冰雹", "storm"),
    99: ("强雷暴", "storm"),
}


def solar_to_lunar(date_obj: dt.date) -> str:
    offset = (date_obj - _LUNAR_ANCHOR_DATE).days
    if offset < 0:
        return ""
    for idx, code in enumerate(_LUNAR_DATA):
        leap = code & 0xF
        leap_days = (30 if (code & 0x10000) else 29) if leap else 0
        month_days = [30 if (code & (0x8000 >> (m - 1))) else 29 for m in range(1, 13)]
        year_total = sum(month_days) + leap_days
        if offset < year_total:
            for m in range(1, 13):
                d_len = month_days[m - 1]
                if offset < d_len:
                    return f"{_LUNAR_MONTHS[m - 1]}月{_LUNAR_DAYS[offset]}"
                offset -= d_len
                if leap == m:
                    if offset < leap_days:
                        return f"闰{_LUNAR_MONTHS[m - 1]}月{_LUNAR_DAYS[offset]}"
                    offset -= leap_days
            return ""
        offset -= year_total
    return ""


def _wind_dir(deg: float) -> str:
    dirs = ["北风", "东北风", "东风", "东南风", "南风", "西南风", "西风", "西北风"]
    idx = int((deg + 22.5) // 45) % 8
    return dirs[idx]


def _wind_level(kmh: float) -> str:
    thresholds = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118]
    lvl = 0
    for i, t in enumerate(thresholds, start=1):
        if kmh >= t:
            lvl = i
    return f"{lvl}级"


def _pm25_to_aqi_label(pm25: float | None, us_aqi: float | None) -> tuple[int, str, str]:
    # China HJ 633-2012 PM2.5 24h simplified breakpoints (more intuitive locally than US AQI)
    if pm25 is not None:
        bps = [
            (0, 35, 0, 50, "优", "good"),
            (35, 75, 50, 100, "良", "ok"),
            (75, 115, 100, 150, "轻度", "mid"),
            (115, 150, 150, 200, "中度", "bad"),
            (150, 250, 200, 300, "重度", "bad"),
        ]
        for c_lo, c_hi, i_lo, i_hi, label, tone in bps:
            if pm25 <= c_hi:
                val = int(round((i_hi - i_lo) / (c_hi - c_lo) * (pm25 - c_lo) + i_lo))
                return val, f"空气{label}", tone
        return 300, "空气严重", "bad"
    if us_aqi is not None:
        val = int(round(us_aqi))
        if val <= 50:
            return val, "空气优", "good"
        if val <= 100:
            return val, "空气良", "ok"
        if val <= 150:
            return val, "空气轻度", "mid"
        return val, "空气差", "bad"
    return 0, "空气--", "good"


def _format_rate(bps: float) -> tuple[str, str]:
    if bps >= 1024 * 1024:
        return f"{bps / (1024 * 1024):.1f}", "M/s"
    if bps >= 1024:
        return f"{bps / 1024:.0f}", "K/s"
    return f"{int(max(0, bps))}", "B/s"


def _format_uptime(seconds: int) -> str:
    days, rem = divmod(max(0, seconds), 86400)
    hours, rem = divmod(rem, 3600)
    mins = rem // 60
    if days > 0:
        return f"{days}天{hours}小时"
    if hours > 0:
        return f"{hours}小时{mins}分"
    return f"{mins}分钟"


def _read_cpu_times() -> tuple[int, int]:
    with open("/proc/stat", "r", encoding="utf-8") as fh:
        parts = fh.readline().split()[1:]
    nums = [int(x) for x in parts]
    idle = nums[3] + (nums[4] if len(nums) > 4 else 0)
    total = sum(nums)
    return idle, total


def _read_mem_pct() -> tuple[int, str, str]:
    info: dict[str, int] = {}
    with open("/proc/meminfo", "r", encoding="utf-8") as fh:
        for line in fh:
            key, val = line.split(":", 1)
            info[key.strip()] = int(val.strip().split()[0])
    total = info.get("MemTotal", 1)
    avail = info.get("MemAvailable", info.get("MemFree", 0))
    used = max(0, total - avail)
    pct = int(round(used * 100.0 / total))
    return pct, f"{used / (1024 * 1024):.1f}G", f"{total / (1024 * 1024):.1f}G"


def _check_service(unit: str, user_scope: bool = False) -> bool:
    if not unit or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.@-]*", unit):
        return False
    cmd = ["systemctl"]
    if user_scope:
        cmd.append("--user")
    cmd.extend(["is-active", "--", unit])
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=2)
        return res.stdout.strip() == "active"
    except Exception:
        return False


class MetricsCollector:
    def __init__(
        self,
        city: str = CITY_NAME,
        lat: float = CITY_LAT,
        lon: float = CITY_LON,
        homelab_services: list[dict[str, Any]] | None = None,
        network_cfg: dict[str, Any] | None = None,
        voice_provider: str = "muse",
    ) -> None:
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._homelab_wake = threading.Event()
        self._network_wake = threading.Event()
        self._weather_wake = threading.Event()
        self._cpu_prev = _read_cpu_times()
        self._net_prev: tuple[float, int, int] | None = None
        self._city = city
        self._lat = lat
        self._lon = lon
        self._homelab_services: list[dict[str, Any]] = list(
            homelab_services if isinstance(homelab_services, list) else DEFAULT_HOMELAB_SERVICES
        )
        self._network_cfg: dict[str, Any] = dict(DEFAULT_NETWORK_CFG)
        if isinstance(network_cfg, dict):
            self._network_cfg.update(network_cfg)
        self._voice_provider = voice_provider

        self.weather: dict[str, Any] = {
            "city": city,
            "temp": "--",
            "condition": "加载中",
            "icon": "sun",
            "high": "--",
            "low": "--",
            "humidity": "--",
            "wind": "--",
            "precip_text": "等待数据",
            "aqi": 0,
            "aqi_label": "空气--",
            "aqi_tone": "good",
            "updated_at": 0,
        }
        self.network: dict[str, Any] = {
            "online": True,
            "latency_ms": None,
            "down_val": "0",
            "down_unit": "K/s",
            "up_val": "0",
            "up_unit": "K/s",
            "devices": 0,
            "wan_ip": "--",
            "wan_uptime": "--",
            "router_load": "--",
            "router_mem_pct": 0,
            "router_ok": False,
            "router_label": str(self._network_cfg.get("router_label") or "路由器"),
        }
        self.homelab: dict[str, Any] = {
            "cpu_pct": 0,
            "mem_pct": 0,
            "mem_used": "--",
            "mem_total": "--",
            "services": {},
            "muse_online": False,
        }
        self._threads: list[threading.Thread] = []

    def update_settings(
        self,
        homelab_services: list[dict[str, Any]] | None = None,
        network_cfg: dict[str, Any] | None = None,
        voice_provider: str | None = None,
    ) -> None:
        with self._lock:
            if isinstance(homelab_services, list):
                self._homelab_services = list(homelab_services)
            if isinstance(network_cfg, dict):
                merged_net = dict(DEFAULT_NETWORK_CFG)
                merged_net.update(network_cfg)
                self._network_cfg = merged_net
                self.network["router_label"] = str(merged_net.get("router_label") or "路由器")
            if voice_provider is not None:
                self._voice_provider = voice_provider
        self._homelab_wake.set()
        self._network_wake.set()

    def start(self) -> None:
        workers = [
            threading.Thread(target=self._loop, args=(self.update_homelab, 3, self._homelab_wake), daemon=True, name="col-homelab"),
            threading.Thread(target=self._loop, args=(self.update_network, 5, self._network_wake), daemon=True, name="col-network"),
            threading.Thread(target=self._loop, args=(self.update_weather, 600, self._weather_wake), daemon=True, name="col-weather"),
        ]
        for t in workers:
            t.start()
            self._threads.append(t)

    def stop(self) -> None:
        self._stop.set()
        self._homelab_wake.set()
        self._network_wake.set()
        self._weather_wake.set()

    def _loop(self, fn, interval: float, wake_ev: threading.Event) -> None:
        while not self._stop.is_set():
            wake_ev.clear()
            try:
                fn()
            except Exception as exc:
                log.warning("Collector %s failed: %s", getattr(fn, "__name__", fn), exc)
            wake_ev.wait(interval)

    def update_homelab(self) -> None:
        idle, total = _read_cpu_times()
        p_idle, p_total = self._cpu_prev
        self._cpu_prev = (idle, total)
        dt_total = max(1, total - p_total)
        dt_idle = max(0, idle - p_idle)
        cpu_pct = int(round(max(0.0, min(100.0, (1.0 - dt_idle / dt_total) * 100.0))))
        mem_pct, mem_used, mem_total = _read_mem_pct()

        with self._lock:
            svc_defs = list(self._homelab_services)
            voice_provider = self._voice_provider

        services: dict[str, bool] = {}
        for item in svc_defs:
            if not isinstance(item, dict):
                continue
            label = str(item.get("label") or "").strip()
            unit = str(item.get("unit") or "").strip()
            if not label or not unit:
                continue
            user_scope = str(item.get("scope") or "system").strip() == "user"
            ok = _check_service(unit, user_scope=user_scope)
            req_sock = str(item.get("require_socket") or "").strip()
            if ok and req_sock:
                ok = os.path.exists(req_sock)
            services[label] = bool(ok)

        if voice_provider == "none":
            muse_online = False
        else:
            muse_svc = _check_service("musegadget.service", user_scope=False)
            muse_sock = os.path.exists("/run/musegadget/musegadget.sock")
            muse_online = bool(muse_svc and muse_sock)

        with self._lock:
            self.homelab = {
                "cpu_pct": cpu_pct,
                "mem_pct": mem_pct,
                "mem_used": mem_used,
                "mem_total": mem_total,
                "services": services,
                "muse_online": muse_online,
            }

    def _ping_latency(self, targets: list[str] | None = None) -> int | None:
        ping_list = targets if targets else ["223.5.5.5", "114.114.114.114"]
        for target in ping_list:
            t = str(target).strip()
            if not t or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.:-]*", t):
                continue
            try:
                res = subprocess.run(
                    ["ping", "-c", "1", "-W", "2", "--", t],
                    capture_output=True,
                    text=True,
                    timeout=3,
                )
                if res.returncode == 0:
                    m = re.search(r"time=([0-9.]+)\s*ms", res.stdout)
                    if m:
                        return int(round(float(m.group(1))))
            except Exception:
                continue
        return None

    def update_network(self) -> None:
        with self._lock:
            net_cfg = dict(self._network_cfg)
        ssh_host = str(net_cfg.get("router_ssh_host") or "").strip()
        wan_iface = str(net_cfg.get("router_wan_iface") or "pppoe-wan").strip()
        lan_bridge = str(net_cfg.get("router_lan_bridge") or "br-lan").strip()
        router_label = str(net_cfg.get("router_label") or "路由器").strip() or "路由器"
        raw_targets = net_cfg.get("ping_targets")
        targets = [str(x).strip() for x in raw_targets if str(x).strip()] if isinstance(raw_targets, list) else ["223.5.5.5", "114.114.114.114"]
        latency = self._ping_latency(targets)

        router_ok = False
        down_val, down_unit = "0", "K/s"
        up_val, up_unit = "0", "K/s"
        devices = 0
        wan_ip = "--"
        wan_uptime = "--"
        router_load = "--"
        router_mem_pct = 0

        if ssh_host and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._@-]*", ssh_host):
            safe_wan = re.sub(r"[^A-Za-z0-9_.-]", "", wan_iface) or "pppoe-wan"
            safe_br = re.sub(r"[^A-Za-z0-9_.-]", "", lan_bridge) or "br-lan"
            remote_cmd = (
                "ubus call network.interface.wan status 2>/dev/null; echo '---SEP---'; "
                f"grep '{safe_wan}:' /proc/net/dev 2>/dev/null; echo '---SEP---'; "
                f"ip neigh show dev {safe_br} 2>/dev/null | grep -cE 'REACHABLE|STALE|DELAY' || echo 0; echo '---SEP---'; "
                "cut -d' ' -f1 /proc/loadavg 2>/dev/null; echo '---SEP---'; "
                "free -m 2>/dev/null | awk '/Mem:/{print $2,$7}'"
            )
            try:
                res = subprocess.run(
                    ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=3", "--", ssh_host, remote_cmd],
                    capture_output=True,
                    text=True,
                    timeout=6,
                )
                if res.returncode == 0 and "---SEP---" in res.stdout:
                    parts = [p.strip() for p in res.stdout.split("---SEP---")]
                    if len(parts) >= 5:
                        router_ok = True
                        try:
                            wan = json.loads(parts[0])
                            addrs = wan.get("ipv4-address") or []
                            if addrs:
                                wan_ip = str(addrs[0].get("address", "--"))
                            if "uptime" in wan:
                                wan_uptime = _format_uptime(int(wan["uptime"]))
                        except Exception:
                            pass

                        line = parts[1]
                        if ":" in line:
                            nums = line.split(":", 1)[1].split()
                            if len(nums) >= 9:
                                rx, tx = int(nums[0]), int(nums[8])
                                now = time.monotonic()
                                if self._net_prev is not None:
                                    p_t, p_rx, p_tx = self._net_prev
                                    elapsed = max(0.5, now - p_t)
                                    rx_bps = max(0.0, (rx - p_rx) / elapsed)
                                    tx_bps = max(0.0, (tx - p_tx) / elapsed)
                                    down_val, down_unit = _format_rate(rx_bps)
                                    up_val, up_unit = _format_rate(tx_bps)
                                self._net_prev = (now, rx, tx)

                        try:
                            devices = int(parts[2].splitlines()[-1].strip())
                        except Exception:
                            devices = 0

                        router_load = parts[3].strip() or "--"
                        try:
                            mt, ma = [int(x) for x in parts[4].split()[:2]]
                            if mt > 0:
                                router_mem_pct = int(round((mt - ma) * 100.0 / mt))
                        except Exception:
                            pass
            except Exception:
                router_ok = False

        with self._lock:
            self.network = {
                "online": latency is not None,
                "latency_ms": latency,
                "down_val": down_val,
                "down_unit": down_unit,
                "up_val": up_val,
                "up_unit": up_unit,
                "devices": devices,
                "wan_ip": wan_ip,
                "wan_uptime": wan_uptime,
                "router_load": router_load,
                "router_mem_pct": router_mem_pct,
                "router_ok": router_ok,
                "router_label": router_label,
            }

    def set_location(self, city: str, lat: float, lon: float) -> None:
        with self._lock:
            self._city = city
            self._lat = lat
            self._lon = lon
            self.weather["city"] = city
        self._weather_wake.set()

    def update_weather(self) -> None:
        with self._lock:
            city, lat, lon = self._city, self._lat, self._lon
        w_url = (
            f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
            "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m"
            "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max"
            f"&timezone={TIMEZONE}&forecast_days=1"
        )
        a_url = (
            f"https://air-quality-api.open-meteo.com/v1/air-quality?latitude={lat}&longitude={lon}"
            f"&current=us_aqi,pm2_5&timezone={TIMEZONE}"
        )
        try:
            with httpx.Client(timeout=8.0) as client:
                wr = client.get(w_url)
                wr.raise_for_status()
                wd = wr.json()
                pm25 = None
                us_aqi = None
                try:
                    ar = client.get(a_url)
                    if ar.status_code == 200:
                        ac = ar.json().get("current") or {}
                        pm25 = ac.get("pm2_5")
                        us_aqi = ac.get("us_aqi")
                except Exception:
                    pass

            cur = wd.get("current") or {}
            daily = wd.get("daily") or {}
            code = int(cur.get("weather_code", 0))
            cond, icon = WMO_MAP.get(code, ("多云", "cloud"))
            temp = int(round(float(cur.get("temperature_2m", 0))))
            hum = int(round(float(cur.get("relative_humidity_2m", 0))))
            w_spd = float(cur.get("wind_speed_10m", 0))
            w_dir = float(cur.get("wind_direction_10m", 0))
            tmax = int(round(float((daily.get("temperature_2m_max") or [temp])[0])))
            tmin = int(round(float((daily.get("temperature_2m_min") or [temp])[0])))
            pprob = int(round(float((daily.get("precipitation_probability_max") or [0])[0])))
            precip_text = "今日无降水" if pprob < 15 else f"降水概率 {pprob}%"
            aqi_val, aqi_label, aqi_tone = _pm25_to_aqi_label(
                float(pm25) if pm25 is not None else None,
                float(us_aqi) if us_aqi is not None else None,
            )
            with self._lock:
                self.weather = {
                    "city": city,
                    "temp": str(temp),
                    "condition": cond,
                    "icon": icon,
                    "high": str(tmax),
                    "low": str(tmin),
                    "humidity": f"{hum}%",
                    "wind": "静风" if w_spd < 1 else f"{_wind_dir(w_dir)}{_wind_level(w_spd)}",
                    "precip_text": precip_text,
                    "aqi": aqi_val,
                    "aqi_label": aqi_label,
                    "aqi_tone": aqi_tone,
                    "updated_at": int(time.time()),
                }
        except Exception:
            pass

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "weather": dict(self.weather),
                "network": dict(self.network),
                "homelab": {
                    **self.homelab,
                    "services": dict(self.homelab.get("services") or {}),
                },
            }
