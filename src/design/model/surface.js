// A two-sided lit mesh for an image or a drawing. For a dedicated canvas.
// const view = surface(canvas, artwork)  // loaded local Image, Canvas or ImageBitmap
// view.draw((u,v)=>[u*canvas.width,v*canvas.height,30*Math.cos(6*u)])
// view.paint(artwork) when the source changes. Call draw after a resize.
// x right, y down, z towards you. All three are in canvas pixels.
// view.live is false for the flat fallback. Call view.dispose() at teardown.

const vertex=`#version 300 es
layout(location=0) in vec3 p;
layout(location=1) in vec3 n;
layout(location=2) in vec2 uv;
uniform vec2 size;
uniform float lens;
out vec3 normal;
out vec2 at;
void main(){
  at=uv;
  normal=n;
  vec2 xy=(2.*p.xy/size-1.)*vec2(1.,-1.);
  gl_Position=vec4(xy,-p.z/(4.*max(size.x,size.y)),1.-p.z*lens);
}`

const fragment=`#version 300 es
precision highp float;
uniform sampler2D art;
uniform vec3 sun;
uniform float strength;
in vec3 normal;
in vec2 at;
out vec4 ink;
void main(){
  vec4 c=texture(art,at);
  if(c.a<.001)discard;
  vec3 n=normalize(normal);
  if(n.z<0.)n=-n;
  float direct=dot(n,sun);
  float light=1.+strength*(max(0.,direct)-max(0.,sun.z));
  ink=vec4(min(c.rgb*clamp(light,0.,2.),vec3(c.a)),c.a);
}`

function setup(g,nx,ny){
  const program=g.createProgram()
  for(const [type,src] of [[g.VERTEX_SHADER,vertex],[g.FRAGMENT_SHADER,fragment]]){
    const shader=g.createShader(type)
    g.shaderSource(shader,src)
    g.compileShader(shader)
    g.attachShader(program,shader)
    g.deleteShader(shader)
  }
  g.linkProgram(program)
  if(!g.getProgramParameter(program,g.LINK_STATUS)){
    g.deleteProgram(program)
    throw Error('Unable to initialise the surface.')
  }
  g.useProgram(program)
  const uniforms=['size','sun','strength','lens'].map(k=>g.getUniformLocation(program,k))
  const points=g.createBuffer(),faces=g.createBuffer()
  g.bindBuffer(g.ARRAY_BUFFER,points)
  for(const [i,n] of [3,3,2].entries()){
    g.enableVertexAttribArray(i)
    g.vertexAttribPointer(i,n,g.FLOAT,false,32,i*12)
  }
  const indices=new Uint16Array(nx*ny*6)
  for(let y=0,k=0;y<ny;y++)for(let x=0;x<nx;x++){
    const i=y*(nx+1)+x,j=i+nx+1
    indices.set([i,i+1,j,j,i+1,j+1],k)
    k+=6
  }
  g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,faces)
  g.bufferData(g.ELEMENT_ARRAY_BUFFER,indices,g.STATIC_DRAW)
  const texture=g.createTexture()
  g.bindTexture(g.TEXTURE_2D,texture)
  for(const k of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D,k,g.CLAMP_TO_EDGE)
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR)
  g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
  g.enable(g.DEPTH_TEST)
  return {uniforms,dispose(){
    g.deleteTexture(texture)
    g.deleteBuffer(faces)
    g.deleteBuffer(points)
    g.deleteProgram(program)
    g.useProgram(null)
  }}
}

export function surface(canvas,source,{columns:nx=48,rows:ny=32}={}){
  if(![nx,ny].every(n=>Number.isInteger(n)&&n>=1&&n<=200))throw Error('Use 1–200 columns and rows.')
  const g=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true})
  const flat=g?null:canvas.getContext('2d')
  if(!g&&!flat)throw Error('Use a dedicated surface canvas.')
  const stride=8*(nx+1),data=new Float32Array(stride*(ny+1))
  for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++){
    const i=y*stride+x*8
    data[i+6]=x/nx
    data[i+7]=y/ny
  }
  let gpu,last,done=false
  function paint(image){
    if(done)throw Error('This surface is disposed.')
    if(g&&!g.isContextLost()){
      g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,image)
      g.generateMipmap(g.TEXTURE_2D)
    }
    source=image
  }
  function draw(map,{strength=.62,light=[-.55,-.5,.68],distance=0}={}){
    if(done)throw Error('This surface is disposed.')
    const {width:w,height:h}=canvas
    if(!g){
      flat.clearRect(0,0,w,h)
      flat.drawImage(source,0,0,w,h)
      return
    }
    if(g.isContextLost())return
    const size=Math.hypot(...light)
    if(light.length!==3||!size||![strength,distance,size].every(Number.isFinite)||distance<0)
      throw Error('Use a light direction [x,y,z] and a nonnegative camera distance.')
    for(let i=0;i<data.length;i+=8){
      const u=data[i+6],v=data[i+7]
      const [x,y,z=0]=map?map(u,v):[w*u,h*v,0]
      if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z)||(distance&&z>=distance))
        throw Error('Return finite [x,y,z] coordinates in front of the camera.')
      data[i]=x;data[i+1]=y;data[i+2]=z
    }
    // Central differences give neighbouring triangles a shared normal.
    for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++){
      const i=y*stride+x*8
      const a=x?i-8:i,b=x<nx?i+8:i,c=y?i-stride:i,d=y<ny?i+stride:i
      const r=data[b]-data[a],s=data[b+1]-data[a+1],t=data[b+2]-data[a+2]
      const u=data[d]-data[c],v=data[d+1]-data[c+1],w=data[d+2]-data[c+2]
      const l=s*w-t*v,m=t*u-r*w,n=r*v-s*u
      const k=Math.sqrt(l*l+m*m+n*n)
      data[i+3]=k?l/k:0;data[i+4]=k?m/k:0;data[i+5]=k?n/k:1
    }
    const [dims,sun,amount,lens]=gpu.uniforms
    g.viewport(0,0,w,h)
    g.uniform2f(dims,w,h)
    g.uniform3f(sun,light[0]/size,light[1]/size,light[2]/size)
    g.uniform1f(amount,strength)
    g.uniform1f(lens,distance?1/distance:0)
    g.bufferData(g.ARRAY_BUFFER,data,g.DYNAMIC_DRAW)
    g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT)
    g.drawElements(g.TRIANGLES,nx*ny*6,g.UNSIGNED_SHORT,0)
    last=[map,{strength,light,distance}]
  }
  function restore(){
    gpu=setup(g,nx,ny)
    paint(source)
    if(last)draw(...last)
  }
  const lost=e=>e.preventDefault()
  if(g){
    restore()
    canvas.addEventListener('webglcontextlost',lost)
    canvas.addEventListener('webglcontextrestored',restore)
  }
  return {live:!!g,paint,draw,dispose(){
    if(done)return
    done=true
    canvas.removeEventListener('webglcontextlost',lost)
    canvas.removeEventListener('webglcontextrestored',restore)
    gpu?.dispose()
    source=last=null
  }}
}
