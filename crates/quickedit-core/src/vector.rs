//! Deterministic vector geometry primitives shared by the editor and WASM core.
const EARTH_RADIUS_M:f64=6_371_008.8;
fn project(p:(f64,f64),o:(f64,f64),cos_lat:f64)->(f64,f64){((p.1-o.1).to_radians()*EARTH_RADIUS_M*cos_lat,(p.0-o.0).to_radians()*EARTH_RADIUS_M)}
fn point_segment_distance_squared(p:(f64,f64),a:(f64,f64),b:(f64,f64))->f64{let dx=b.0-a.0;let dy=b.1-a.1;let len=dx*dx+dy*dy;let t=if len<=f64::EPSILON{0.0}else{(((p.0-a.0)*dx+(p.1-a.1)*dy)/len).clamp(0.0,1.0)};(p.0-a.0-t*dx).powi(2)+(p.1-a.1-t*dy).powi(2)}
/// Ray-casting point-in-polygon test. Points are (latitude, longitude); boundary is inside.
pub fn point_in_polygon(point:(f64,f64),ring:&[(f64,f64)])->bool{
 if ring.len()<3||!point.0.is_finite()||!point.1.is_finite(){return false;}
 let mean_lat=ring.iter().map(|p|p.0).sum::<f64>()/ring.len() as f64;let cos_lat=mean_lat.to_radians().cos();let origin=ring[0];let p=project(point,origin,cos_lat);
 let projected:Vec<(f64,f64)>=ring.iter().map(|&v|project(v,origin,cos_lat)).collect();let mut inside=false;
 for i in 0..projected.len(){let a=projected[i];let b=projected[(i+1)%projected.len()];if point_segment_distance_squared(p,a,b)<=1e-12{return true;}if(a.1>p.1)!=(b.1>p.1){let crossing=(b.0-a.0)*(p.1-a.1)/(b.1-a.1)+a.0;if p.0<crossing{inside=!inside;}}}inside
}
/// Ramer-Douglas-Peucker simplification. Returns original point indices; endpoints are retained.
pub fn simplify_polyline_indices(points:&[(f64,f64)],tolerance_m:f64)->Vec<usize>{
 let n=points.len();if n<=2||!tolerance_m.is_finite()||tolerance_m<=0.0{return(0..n).collect();}
 let mean_lat=points.iter().map(|p|p.0).sum::<f64>()/n as f64;let cos_lat=mean_lat.to_radians().cos();let origin=points[0];
 let projected:Vec<(f64,f64)>=points.iter().map(|&p|project(p,origin,cos_lat)).collect();let mut keep=vec![false;n];keep[0]=true;keep[n-1]=true;
 let mut stack=vec![(0usize,n-1)];let threshold=tolerance_m*tolerance_m;
 while let Some((start,end))=stack.pop(){if end<=start+1{continue;}let mut farthest=0.0;let mut index=None;
  for i in start+1..end{let d=point_segment_distance_squared(projected[i],projected[start],projected[end]);if d>farthest{farthest=d;index=Some(i);}}
  if farthest>threshold{if let Some(i)=index{keep[i]=true;stack.push((start,i));stack.push((i,end));}}
 }keep.iter().enumerate().filter_map(|(i,v)|v.then_some(i)).collect()
}
#[cfg(test)]mod tests{use super::*;
#[test]fn point_in_polygon_inside_outside_boundary(){let ring=[(0.0,0.0),(0.0,0.01),(0.01,0.01),(0.01,0.0)];assert!(point_in_polygon((0.005,0.005),&ring));assert!(!point_in_polygon((0.02,0.005),&ring));assert!(point_in_polygon((0.0,0.005),&ring));assert!(!point_in_polygon((0.0,0.0),&[]));}
#[test]fn simplify_keeps_endpoints_and_bends(){let line=[(0.0,0.0),(0.000001,0.001),(0.0,0.002),(0.001,0.003)];let ids=simplify_polyline_indices(&line,0.2);assert_eq!(ids.first(),Some(&0));assert_eq!(ids.last(),Some(&3));assert!(ids.len()>=3);assert_eq!(simplify_polyline_indices(&line,0.0),vec![0,1,2,3]);}}
