"""Optional Cycles preview renders used while tuning the models (not needed to build them)."""
import bpy, mathutils, math, os
def setup_render(path, objs, res=420, views=((0,-1,0.15),(0.7,-0.7,0.2)), samples=12, colors=None):
    sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=samples; sc.cycles.device='CPU'
    sc.render.resolution_x=res*len(views); sc.render.resolution_y=res
    # gather bounds
    pts=[o.matrix_world@v.co for o in objs for v in o.data.vertices]
    mn=mathutils.Vector((min(p.x for p in pts),min(p.y for p in pts),min(p.z for p in pts)));mx=mathutils.Vector((max(p.x for p in pts),max(p.y for p in pts),max(p.z for p in pts)))
    c=(mn+mx)/2; size=max(mx-mn)
    w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[1].default_value=0.35
    mat=bpy.data.materials.new('clay'); mat.use_nodes=True; mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(0.75,0.68,0.58,1); mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=0.8
    for o in objs:
        o.data.materials.clear()
        col = (colors or {}).get(o.name)
        if col:
            m2 = bpy.data.materials.new(o.name + '_m'); m2.use_nodes = True
            b = m2.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = 0.7
            o.data.materials.append(m2)
        else:
            o.data.materials.append(mat)
    ld=bpy.data.lights.new('k','SUN'); ld.energy=3.5; lo=bpy.data.objects.new('k',ld); sc.collection.objects.link(lo); lo.rotation_euler=(math.radians(50),0,math.radians(-35))
    imgs=[]
    from PIL import Image
    for i,v in enumerate(views):
        cd=bpy.data.cameras.new('c'); cd.lens=50; co=bpy.data.objects.new('c',cd); sc.collection.objects.link(co)
        d=mathutils.Vector(v).normalized(); co.location=c+d*size*2.6
        co.rotation_euler=(c-co.location).to_track_quat('-Z','Y').to_euler(); sc.camera=co
        sc.render.resolution_x=res; sc.render.filepath=f'/tmp/_v{i}_{os.getpid()}.png'; bpy.ops.render.render(write_still=True); imgs.append(Image.open(f'/tmp/_v{i}_{os.getpid()}.png').convert('RGB'))
    W=Image.new('RGB',(res*len(imgs),res));[W.paste(im,(i*res,0)) for i,im in enumerate(imgs)];W.save(path)
