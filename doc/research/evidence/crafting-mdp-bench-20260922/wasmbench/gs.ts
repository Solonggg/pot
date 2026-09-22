// 稀疏 CSR Gauss-Seidel 一轮：v[i] = c[i] + gamma * sum p*v[next]
export function sweep(n: i32, start: usize, nexts: usize, probs: usize, v: usize, gamma: f64): f64 {
  let delta: f64 = 0
  for (let i = 0; i < n; i++) {
    const a = load<i32>(start + (i << 2)); const b = load<i32>(start + ((i + 1) << 2))
    let acc: f64 = 0
    for (let k = a; k < b; k++) acc += <f64>load<f32>(probs + (k << 2)) * load<f64>(v + (load<i32>(nexts + (k << 2)) << 3))
    const nv = 1 + gamma * acc
    const d = nv - load<f64>(v + (i << 3)); delta += d < 0 ? -d : d
    store<f64>(v + (i << 3), nv)
  }
  return delta
}
