using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Windows.Media;
using System.Windows.Media.Imaging;

public static class MapVectorizer
{
    public class ExtractedRegion
    {
        public string Id;
        public string Name;
        public int AreaPx;
        public double CxPx;
        public double CyPx;
        public double CxCoord;
        public double CyCoord;
        public List<List<double[]>> Rings = new List<List<double[]>>();
        public string BorderLevel = "internal";
    }

    public static byte[] LoadGray(string path, out int w, out int h, bool autoCropBlackFooter)
    {
        using (var fs = File.OpenRead(path))
        {
            var dec = BitmapDecoder.Create(fs, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            var fmt = new FormatConvertedBitmap(dec.Frames[0], PixelFormats.Bgra32, null, 0);
            w = fmt.PixelWidth;
            int rawH = fmt.PixelHeight;
            byte[] buf = new byte[w * rawH * 4];
            fmt.CopyPixels(buf, w * 4, 0);

            byte[] rawGray = new byte[w * rawH];
            for (int i = 0; i < w * rawH; i++)
            {
                int idx = i * 4;
                rawGray[i] = (byte)((buf[idx + 2] * 30 + buf[idx + 1] * 59 + buf[idx] * 11) / 100);
            }

            h = rawH;
            if (autoCropBlackFooter)
            {
                // Find the top of the bottom black bar by scanning up from the bottom until we see mostly-white ocean rows
                int y = rawH - 1;
                while (y > rawH / 2)
                {
                    int darkCount = 0;
                    for (int x = 0; x < w; x++)
                        if (rawGray[y * w + x] < 60) darkCount++;
                    if (darkCount > w * 0.45) { y--; continue; }
                    // Check if previous 5 rows are also non-footer
                    break;
                }
                // Step up a few extra pixels to clear any JPEG edge ringing above the black bar
                h = Math.Max(1, Math.Min(rawH, y - 4));
            }

            if (h == rawH) return rawGray;
            byte[] cropped = new byte[w * h];
            Buffer.BlockCopy(rawGray, 0, cropped, 0, w * h);
            return cropped;
        }
    }

    public static bool[] ThresholdAndFilterBorders(
        byte[] gray, int w, int h,
        int grayThresh,
        int minComponentPx,
        int maskRectX0, int maskRectY0, int maskRectX1, int maskRectY1,
        bool close1px)
    {
        bool[] raw = new bool[w * h];
        for (int y = 0; y < h; y++)
        {
            for (int x = 0; x < w; x++)
            {
                if (x >= maskRectX0 && x <= maskRectX1 && y >= maskRectY0 && y <= maskRectY1)
                    continue;
                if (gray[y * w + x] < grayThresh)
                    raw[y * w + x] = true;
            }
        }

        // Optional 1px morphological closing to bridge tiny anti-aliased breaks in thin borders
        bool[] work = raw;
        if (close1px)
        {
            bool[] dil = new bool[w * h];
            for (int y = 1; y < h - 1; y++)
            {
                for (int x = 1; x < w - 1; x++)
                {
                    int idx = y * w + x;
                    if (raw[idx] || raw[idx - 1] || raw[idx + 1] || raw[idx - w] || raw[idx + w])
                        dil[idx] = true;
                }
            }
            bool[] ero = new bool[w * h];
            for (int y = 1; y < h - 1; y++)
            {
                for (int x = 1; x < w - 1; x++)
                {
                    int idx = y * w + x;
                    if (dil[idx] && dil[idx - 1] && dil[idx + 1] && dil[idx - w] && dil[idx + w])
                        ero[idx] = true;
                }
            }
            // Keep original border pixels plus closed bridge pixels
            work = new bool[w * h];
            for (int i = 0; i < w * h; i++) work[i] = raw[i] || ero[i];
        }

        if (minComponentPx <= 1) return work;

        // 8-connected component filtering to strip interior text characters while preserving border graph
        int[] vis = new int[w * h];
        bool[] kept = new bool[w * h];
        var q = new Queue<int>();
        var comp = new List<int>();
        int[] dx = { -1, 0, 1, -1, 1, -1, 0, 1 };
        int[] dy = { -1, -1, -1, 0, 0, 1, 1, 1 };

        for (int i = 0; i < w * h; i++)
        {
            if (!work[i] || vis[i] != 0) continue;
            comp.Clear();
            q.Clear();
            vis[i] = 1;
            q.Enqueue(i);
            while (q.Count > 0)
            {
                int cur = q.Dequeue();
                comp.Add(cur);
                int cx = cur % w, cy = cur / w;
                for (int d = 0; d < 8; d++)
                {
                    int nx = cx + dx[d], ny = cy + dy[d];
                    if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                    int ni = ny * w + nx;
                    if (work[ni] && vis[ni] == 0)
                    {
                        vis[ni] = 1;
                        q.Enqueue(ni);
                    }
                }
            }
            if (comp.Count >= minComponentPx)
            {
                foreach (int idx in comp) kept[idx] = true;
            }
        }
        return kept;
    }

    public static List<ExtractedRegion> ExtractRegions(
        bool[] border, int w, int h,
        int minAreaPx,
        int dilateIntoBorderSteps,
        double rdpEpsilon,
        string idPrefix,
        string borderLevel,
        int[][] extraOceanSeeds,
        out int[] finalLabels)
    {
        // Step 1: Flood fill exterior ocean from all image edges (and optional inland sea seeds) on !border
        int[] label = new int[w * h]; // -1 = exterior ocean, 0 = unassigned/border, >0 = region ID
        var q = new Queue<int>();

        Action<int, int> seedOcean = (sx, sy) =>
        {
            if (sx < 0 || sx >= w || sy < 0 || sy >= h) return;
            int idx = sy * w + sx;
            if (!border[idx] && label[idx] == 0)
            {
                label[idx] = -1;
                q.Enqueue(idx);
            }
        };

        for (int x = 0; x < w; x++) { seedOcean(x, 0); seedOcean(x, h - 1); }
        for (int y = 0; y < h; y++) { seedOcean(0, y); seedOcean(w - 1, y); }
        if (extraOceanSeeds != null)
        {
            foreach (var pt in extraOceanSeeds)
                if (pt != null && pt.Length >= 2) seedOcean(pt[0], pt[1]);
        }

        int[] dx4 = { 1, -1, 0, 0 };
        int[] dy4 = { 0, 0, 1, -1 };

        while (q.Count > 0)
        {
            int cur = q.Dequeue();
            int cx = cur % w, cy = cur / w;
            for (int d = 0; d < 4; d++)
            {
                int nx = cx + dx4[d], ny = cy + dy4[d];
                if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                int ni = ny * w + nx;
                if (!border[ni] && label[ni] == 0)
                {
                    label[ni] = -1;
                    q.Enqueue(ni);
                }
            }
        }

        // Step 2: Label all interior white regions
        int nextId = 1;
        var validRegionIds = new List<int>();
        var regionPixelCounts = new Dictionary<int, int>();

        for (int i = 0; i < w * h; i++)
        {
            if (border[i] || label[i] != 0) continue;
            var pixels = new List<int>();
            q.Clear();
            label[i] = nextId;
            q.Enqueue(i);
            while (q.Count > 0)
            {
                int cur = q.Dequeue();
                pixels.Add(cur);
                int cx = cur % w, cy = cur / w;
                for (int d = 0; d < 4; d++)
                {
                    int nx = cx + dx4[d], ny = cy + dy4[d];
                    if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                    int ni = ny * w + nx;
                    if (!border[ni] && label[ni] == 0)
                    {
                        label[ni] = nextId;
                        q.Enqueue(ni);
                    }
                }
            }
            if (pixels.Count >= minAreaPx)
            {
                validRegionIds.Add(nextId);
                regionPixelCounts[nextId] = pixels.Count;
                nextId++;
            }
            else
            {
                // Tiny speck/hole inside a character or border corner -> leave as 0 (border) so neighbors absorb it
                foreach (int p in pixels) label[p] = 0;
            }
        }

        // Step 3: Multi-source BFS dilation into border pixels (0) so adjacent regions share exact centerlines!
        // Ocean (-1) also participates at equal speed so coastlines stay centered on the coastline border.
        int[] dist = new int[w * h];
        var bfs = new Queue<int>();
        for (int i = 0; i < w * h; i++)
        {
            if (label[i] != 0)
            {
                dist[i] = 0;
                // Only enqueue boundary pixels adjacent to 0
                int cx = i % w, cy = i / w;
                bool adjZero = false;
                for (int d = 0; d < 4; d++)
                {
                    int nx = cx + dx4[d], ny = cy + dy4[d];
                    if (nx >= 0 && nx < w && ny >= 0 && ny < h && label[ny * w + nx] == 0)
                    {
                        adjZero = true;
                        break;
                    }
                }
                if (adjZero) bfs.Enqueue(i);
            }
            else
            {
                dist[i] = int.MaxValue;
            }
        }

        while (bfs.Count > 0)
        {
            int cur = bfs.Dequeue();
            if (dist[cur] >= dilateIntoBorderSteps) continue;
            int cx = cur % w, cy = cur / w;
            int curLabel = label[cur];
            int nextDist = dist[cur] + 1;
            for (int d = 0; d < 4; d++)
            {
                int nx = cx + dx4[d], ny = cy + dy4[d];
                if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                int ni = ny * w + nx;
                if (label[ni] == 0)
                {
                    label[ni] = curLabel;
                    dist[ni] = nextDist;
                    bfs.Enqueue(ni);
                }
            }
        }

        finalLabels = label;

        // Step 4: Compute centroids & trace crack-edge contours for each region
        var sumX = new Dictionary<int, double>();
        var sumY = new Dictionary<int, double>();
        var cnt = new Dictionary<int, int>();
        foreach (int rid in validRegionIds) { sumX[rid] = 0; sumY[rid] = 0; cnt[rid] = 0; }

        for (int y = 0; y < h; y++)
        {
            for (int x = 0; x < w; x++)
            {
                int rid = label[y * w + x];
                if (rid > 0)
                {
                    sumX[rid] += x;
                    sumY[rid] += y;
                    cnt[rid]++;
                }
            }
        }

        // Coordinate scaling: normalize X to [0..100], Y preserving exact aspect ratio (north-up!)
        double scale = 100.0 / w;
        var regions = new List<ExtractedRegion>();

        foreach (int rid in validRegionIds)
        {
            if (cnt[rid] < minAreaPx) continue;
            var loops = TraceRegionCrackLoops(label, w, h, rid);
            if (loops.Count == 0) continue;

            // Keep outer ring(s) with positive signed area (clockwise in screen Y-down = outer boundary)
            var keptRings = new List<List<double[]>>();
            foreach (var loop in loops)
            {
                double area = SignedAreaScreen(loop);
                if (area <= 15.0) continue; // skip tiny holes/noise
                var simp = SimplifyClosedRing(loop, rdpEpsilon);
                if (simp.Count < 4) continue;
                var coords = new List<double[]>(simp.Count);
                foreach (var pt in simp)
                {
                    double lon = Math.Round(pt[0] * scale, 2);
                    double lat = Math.Round((h - pt[1]) * scale, 2);
                    coords.Add(new[] { lon, lat });
                }
                keptRings.Add(coords);
            }
            if (keptRings.Count == 0) continue;

            // Sort rings largest first
            keptRings = keptRings.OrderByDescending(r => r.Count).ToList();

            double cxPx = sumX[rid] / cnt[rid];
            double cyPx = sumY[rid] / cnt[rid];
            regions.Add(new ExtractedRegion
            {
                Id = idPrefix + "_" + rid.ToString("D3"),
                Name = idPrefix + "_" + rid.ToString("D3"),
                AreaPx = cnt[rid],
                CxPx = cxPx,
                CyPx = cyPx,
                CxCoord = Math.Round(cxPx * scale, 2),
                CyCoord = Math.Round((h - cyPx) * scale, 2),
                Rings = keptRings,
                BorderLevel = borderLevel
            });
        }

        return regions;
    }

    // Exact topological crack-edge tracer on pixel grid corners (0..w, 0..h)
    private static List<List<double[]>> TraceRegionCrackLoops(int[] label, int w, int h, int targetId)
    {
        // Directed boundary edges keeping targetId on the RIGHT side (clockwise in screen Y-down coordinates)
        var edges = new Dictionary<long, List<long>>();
        Action<int, int, int, int> addEdge = (x0, y0, x1, y1) =>
        {
            long k0 = ((long)y0 << 20) | (uint)x0;
            long k1 = ((long)y1 << 20) | (uint)x1;
            List<long> list;
            if (!edges.TryGetValue(k0, out list))
            {
                list = new List<long>(2);
                edges[k0] = list;
            }
            list.Add(k1);
        };

        for (int y = 0; y < h; y++)
        {
            for (int x = 0; x < w; x++)
            {
                if (label[y * w + x] != targetId) continue;
                // Top edge: (x, y) -> (x+1, y)
                if (y == 0 || label[(y - 1) * w + x] != targetId) addEdge(x, y, x + 1, y);
                // Right edge: (x+1, y) -> (x+1, y+1)
                if (x == w - 1 || label[y * w + (x + 1)] != targetId) addEdge(x + 1, y, x + 1, y + 1);
                // Bottom edge: (x+1, y+1) -> (x, y+1)
                if (y == h - 1 || label[(y + 1) * w + x] != targetId) addEdge(x + 1, y + 1, x, y + 1);
                // Left edge: (x, y+1) -> (x, y)
                if (x == 0 || label[y * w + (x - 1)] != targetId) addEdge(x, y + 1, x, y);
            }
        }

        var loops = new List<List<double[]>>();
        while (edges.Count > 0)
        {
            var first = edges.First();
            long start = first.Key;
            long cur = start;
            var pts = new List<double[]>();

            while (true)
            {
                int cx = (int)(cur & 0xFFFFF);
                int cy = (int)(cur >> 20);
                pts.Add(new double[] { cx, cy });

                List<long> nexts;
                if (!edges.TryGetValue(cur, out nexts) || nexts.Count == 0) break;
                long nxt = nexts[nexts.Count - 1];
                nexts.RemoveAt(nexts.Count - 1);
                if (nexts.Count == 0) edges.Remove(cur);
                cur = nxt;
                if (cur == start) break;
            }

            if (pts.Count >= 4)
            {
                // Remove collinear intermediate grid steps first
                var clean = new List<double[]>();
                int n = pts.Count;
                for (int i = 0; i < n; i++)
                {
                    var prev = pts[(i - 1 + n) % n];
                    var curr = pts[i];
                    var next = pts[(i + 1) % n];
                    double dx1 = curr[0] - prev[0], dy1 = curr[1] - prev[1];
                    double dx2 = next[0] - curr[0], dy2 = next[1] - curr[1];
                    if (Math.Abs(dx1 * dy2 - dy1 * dx2) > 1e-6)
                        clean.Add(curr);
                }
                if (clean.Count >= 3)
                {
                    clean.Add(clean[0]);
                    loops.Add(clean);
                }
            }
        }

        return loops;
    }

    private static double SignedAreaScreen(List<double[]> ring)
    {
        double a = 0;
        for (int i = 0; i < ring.Count - 1; i++)
            a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
        return a * 0.5;
    }

    private static List<double[]> SimplifyClosedRing(List<double[]> ring, double eps)
    {
        if (ring.Count <= 4) return ring;
        // Split closed ring at farthest pair of vertices for symmetric RDP simplification
        int n = ring.Count - 1;
        int idxA = 0, idxB = n / 2;
        double bestDist = -1;
        for (int i = 0; i < n; i++)
        {
            double d = Math.Pow(ring[i][0] - ring[0][0], 2) + Math.Pow(ring[i][1] - ring[0][1], 2);
            if (d > bestDist) { bestDist = d; idxB = i; }
        }
        var part1 = new List<double[]>();
        for (int i = idxA; i <= idxB; i++) part1.Add(ring[i]);
        var part2 = new List<double[]>();
        for (int i = idxB; i <= n; i++) part2.Add(ring[i]);

        var s1 = Rdp(part1, eps);
        var s2 = Rdp(part2, eps);
        var res = new List<double[]>(s1.Count + s2.Count);
        res.AddRange(s1);
        for (int i = 1; i < s2.Count; i++) res.Add(s2[i]);
        return res;
    }

    private static List<double[]> Rdp(List<double[]> pts, double eps)
    {
        if (pts.Count <= 2) return new List<double[]>(pts);
        double maxDist = 0;
        int idx = 0;
        var a = pts[0];
        var b = pts[pts.Count - 1];
        double dx = b[0] - a[0], dy = b[1] - a[1];
        double lenSq = dx * dx + dy * dy;

        for (int i = 1; i < pts.Count - 1; i++)
        {
            double dist;
            if (lenSq < 1e-9)
                dist = Math.Sqrt(Math.Pow(pts[i][0] - a[0], 2) + Math.Pow(pts[i][1] - a[1], 2));
            else
            {
                double t = Math.Max(0, Math.Min(1, ((pts[i][0] - a[0]) * dx + (pts[i][1] - a[1]) * dy) / lenSq));
                double px = a[0] + t * dx, py = a[1] + t * dy;
                dist = Math.Sqrt(Math.Pow(pts[i][0] - px, 2) + Math.Pow(pts[i][1] - py, 2));
            }
            if (dist > maxDist) { maxDist = dist; idx = i; }
        }

        if (maxDist > eps)
        {
            var left = Rdp(pts.GetRange(0, idx + 1), eps);
            var right = Rdp(pts.GetRange(idx, pts.Count - idx), eps);
            left.RemoveAt(left.Count - 1);
            left.AddRange(right);
            return left;
        }
        return new List<double[]> { a, b };
    }

    public static void RenderPreview(
        List<ExtractedRegion> regions,
        List<ExtractedRegion> majorRegions,
        int w, int h,
        string outPng)
    {
        double scale = 100.0 / w;
        using (var bmp = new Bitmap(w, h))
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(System.Drawing.Color.FromArgb(10, 14, 22));

            var rng = new Random(42);
            foreach (var r in regions)
            {
                var fillColor = System.Drawing.Color.FromArgb(
                    135,
                    60 + rng.Next(150),
                    70 + rng.Next(150),
                    90 + rng.Next(140));
                using (var br = new SolidBrush(fillColor))
                using (var pen = new System.Drawing.Pen(System.Drawing.Color.FromArgb(140, 210, 225, 240), 1.0f))
                {
                    foreach (var ring in r.Rings)
                    {
                        var pts = ring.Select(c => new PointF((float)(c[0] / scale), (float)(h - c[1] / scale))).ToArray();
                        if (pts.Length >= 3)
                        {
                            g.FillPolygon(br, pts);
                            g.DrawPolygon(pen, pts);
                        }
                    }
                }
            }

            if (majorRegions != null)
            {
                using (var mpen = new System.Drawing.Pen(System.Drawing.Color.FromArgb(230, 250, 204, 21), 2.4f))
                {
                    foreach (var mr in majorRegions)
                    {
                        foreach (var ring in mr.Rings)
                        {
                            var pts = ring.Select(c => new PointF((float)(c[0] / scale), (float)(h - c[1] / scale))).ToArray();
                            if (pts.Length >= 3) g.DrawPolygon(mpen, pts);
                        }
                    }
                }
            }

            using (var font = new Font("Consolas", 8f, FontStyle.Bold))
            using (var tb = new SolidBrush(System.Drawing.Color.White))
            {
                foreach (var r in regions)
                {
                    if (r.AreaPx >= 600)
                    {
                        string shortId = r.Id.Substring(r.Id.LastIndexOf('_') + 1);
                        g.DrawString(shortId, font, tb, (float)r.CxPx - 10, (float)r.CyPx - 6);
                    }
                }
            }

            Directory.CreateDirectory(Path.GetDirectoryName(outPng));
            bmp.Save(outPng, ImageFormat.Png);
        }
    }

    public static string ToGeoJsonArray(List<ExtractedRegion> regions)
    {
        var inv = CultureInfo.InvariantCulture;
        var sb = new StringBuilder();
        sb.Append('[');
        for (int i = 0; i < regions.Count; i++)
        {
            if (i > 0) sb.Append(',');
            var r = regions[i];
            sb.Append("{\"id\":\"").Append(r.Id).Append("\",");
            sb.Append("\"name\":\"").Append(r.Name).Append("\",");
            sb.Append("\"borderLevel\":\"").Append(r.BorderLevel).Append("\",");
            sb.Append("\"cx\":").Append(r.CxCoord.ToString(inv)).Append(',');
            sb.Append("\"cy\":").Append(r.CyCoord.ToString(inv)).Append(',');
            sb.Append("\"geometry\":{\"type\":\"");
            if (r.Rings.Count == 1)
            {
                sb.Append("Polygon\",\"coordinates\":[");
                AppendRing(sb, r.Rings[0], inv);
                sb.Append("]}}");
            }
            else
            {
                sb.Append("MultiPolygon\",\"coordinates\":[");
                for (int k = 0; k < r.Rings.Count; k++)
                {
                    if (k > 0) sb.Append(',');
                    sb.Append('[');
                    AppendRing(sb, r.Rings[k], inv);
                    sb.Append(']');
                }
                sb.Append("]}}");
            }
        }
        sb.Append(']');
        return sb.ToString();
    }

    private static void AppendRing(StringBuilder sb, List<double[]> ring, CultureInfo inv)
    {
        sb.Append('[');
        for (int i = 0; i < ring.Count; i++)
        {
            if (i > 0) sb.Append(',');
            sb.Append('[').Append(ring[i][0].ToString(inv)).Append(',').Append(ring[i][1].ToString(inv)).Append(']');
        }
        sb.Append(']');
    }
}
