import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function readModelEdits(directory) {
    try { return JSON.parse(await readFile(join(directory,'model-edits','index.json'),'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

export async function serveModelEdit(directory, name, req, res) {
    if (name === 'model-edits/revisions.json') {
        let bytes;
        try { bytes = await readFile(join(directory, name)); }
        catch (error) { if (error.code !== 'ENOENT') throw error; bytes = Buffer.from('{}'); }
        res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store','Content-Length':bytes.length});
        res.end(req.method === 'HEAD' ? undefined : bytes);
        return true;
    }
    if (!/^model-edits\/[a-f0-9]{64}\.(bin|png)$/.test(name)) return false;
    try {
        const bytes = await readFile(join(directory,name));
        res.writeHead(200, {'Content-Type':name.endsWith('.png')?'image/png':'application/octet-stream',
            'Cache-Control':'private, max-age=31536000, immutable', 'Content-Length':bytes.length});
        res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        res.writeHead(404);res.end();
    }
    return true;
}
