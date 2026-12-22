const { describe, it, afterEach } = require('node:test')
const net = require('node:net')
const expect = require('chai').expect
const cero = require('../index')

const routers = {
  sequential: require('../lib/router/sequential'),
  trie: require('../lib/router/trie')
}

for (const [name, create] of Object.entries(routers)) {
  describe(`security regressions - ${name} router`, () => {
    let server

    afterEach(() => {
      if (server) {
        server.closeAllConnections()
        server.close()
        server = undefined
      }
    })

    // Write raw bytes, so targets and pipelining are not normalised by a
    // client. The last request must carry `Connection: close`.
    const send = async (router, ...requests) => {
      server = cero({ router }).server
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
      return new Promise((resolve) => {
        let out = ''
        const socket = net.connect(server.address().port, '127.0.0.1', () => {
          socket.write(requests.map((line, i) =>
            `${line} HTTP/1.1\r\nHost: x\r\n${i === requests.length - 1 ? 'Connection: close\r\n' : ''}\r\n`
          ).join(''))
        })
        socket.on('data', (chunk) => { out += chunk })
        socket.on('error', () => {})
        socket.on('close', () => resolve(out))
      })
    }

    const deny = (req, res) => {
      res.statusCode = 401
      res.end('DENIED')
    }
    const secret = (req, res) => res.end('SECRET')

    for (const [guard, mount, target] of [
      ['/admin', '/', '//admin/x'],
      ['/api/admin', '/api/', '/api//admin/x'],
      ['/admin', /^\//, '//admin/x'],
      ['/api/admin', /^\/api\//, '/api//admin/x'],
      ['/api/admin', /^\/api\/+/, '/api//admin/x']
    ]) {
      it(`a double slash cannot skip the ${guard} guard through a router mounted at ${mount}`, async () => {
        const child = create()
        child.get('/admin/x', secret)
        const router = create()
        router.use(guard, deny)
        router.use(mount, child)
        expect(await send(router, `GET ${target}`)).to.not.include('SECRET')
      })
    }

    it('still routes through a router mounted at /', async () => {
      const child = create()
      child.get('/x', (req, res) => res.end(req.url))
      const router = create()
      router.use('/', child)
      expect(await send(router, 'GET /x?a=1')).to.include('/x?a=1')
    })

    it('still routes through a RegExp mount that consumes the trailing slash', async () => {
      const child = create()
      child.get('/x', (req, res) => res.end(req.url))
      const router = create()
      router.use(/^\/api\//, child)
      expect(await send(router, 'GET /api/x?a=1')).to.include('/x?a=1')
    })

    it('restores the URL of the right level around a root mount in a nested router', () => {
      const seen = []
      const leaf = create()
      leaf.get('/b', (req, res, next) => next())
      const mid = create()
      mid.use('/', leaf, (req, res, next) => {
        seen.push(req.url)
        next()
      })
      const router = create()
      router.use('/a', mid, (req) => seen.push(req.url))
      router.lookup({ method: 'GET', url: '/a/b' }, { end () {} })
      expect(seen).to.deep.equal(['/b', '/a/b'])
    })

    it('strips a mount prefix registered without a leading slash', () => {
      let url
      const child = create()
      child.use((req) => { url = req.url })
      const router = create()
      router.use('admin', child)
      router.lookup({ method: 'GET', url: '/admin/x' }, { end () {} })
      expect(url).to.equal('/x')
    })

    it('an absolute-form target cannot reach a RegExp route past global middleware', async () => {
      const router = create()
      router.use(deny)
      router.get(/\/admin$/, secret)
      expect(await send(router, 'GET http://host/admin')).to.not.include('SECRET')
    })

    it('drops body headers of the failed response, keeps the others', async () => {
      const router = create()
      router.get('/boom', (req, res) => {
        res.setHeader('Content-Length', 60)
        res.setHeader('Content-Encoding', 'gzip')
        res.setHeader('ETag', '"v1"')
        res.setHeader('X-Frame-Options', 'DENY')
        throw new Error('boom')
      })
      const out = await send(router, 'GET /boom')
      expect(out).to.match(/^HTTP\/1.1 500 /)
      expect(out).to.not.match(/content-length: 60/i)
      expect(out).to.include('Internal Server Error')
      expect(out).to.not.match(/content-encoding|etag/i)
      expect(out).to.match(/x-frame-options: DENY/i)
    })

    it('drops a stale Content-Length for custom and broken error handlers too', async () => {
      for (const errorHandler of [
        (err, req, res) => { res.statusCode = 500; res.end(err.message) },
        (err, req, res) => { res.setHeader('Content-Length', 60); throw err }
      ]) {
        const router = create({ errorHandler })
        router.get('/boom', (req, res) => {
          res.setHeader('Content-Length', 60)
          throw new Error('boom')
        })
        const out = await send(router, 'GET /boom')
        expect(out).to.match(/^HTTP\/1.1 500 /)
        expect(out).to.not.match(/content-length: 60/i)
        server.close()
      }
    })

    for (const [how, start] of [
      ['setHeader', (res) => res.setHeader('Content-Length', 60)],
      ['writeHead', (res) => res.writeHead(200, { 'Content-Length': 60 })]
    ]) {
      it(`closes the connection when a fixed-length body (${how}) fails midway`, async () => {
        const router = create()
        router.get('/boom', (req, res) => {
          start(res)
          res.write('partial')
          throw new Error('boom')
        })
        router.get('/next', (req, res) => res.end('NEXT'))
        const out = await send(router, 'GET /boom', 'GET /next')
        expect(out).to.include('partial') // written bytes are still flushed
        expect(out).to.not.include('NEXT')
      })
    }

    it('closes the connection when the failed response was queued behind a slow one', { timeout: 3000 }, async () => {
      const router = create()
      router.get('/slow', (req, res) => { setTimeout(() => res.end('FIRST'), 50) })
      router.get('/boom', (req, res) => {
        res.setHeader('Content-Length', 60)
        res.write('partial')
        throw new Error('boom')
      })
      router.get('/next', (req, res) => res.end('NEXT'))
      const out = await send(router, 'GET /slow', 'GET /boom', 'GET /next')
      expect(out).to.include('FIRST')
      expect(out).to.include('partial')
      expect(out).to.not.include('NEXT')
    })

    it('keeps the connection when the failed response is still well framed', async () => {
      const router = create()
      router.get('/chunked', (req, res) => {
        res.write('partial')
        throw new Error('boom')
      })
      router.get('/empty', (req, res) => {
        res.writeHead(204).flushHeaders()
        throw new Error('boom')
      })
      router.get('/ended', (req, res) => {
        res.end('ended')
        throw new Error('boom')
      })
      router.get('/next', (req, res) => res.end('NEXT'))
      const out = await send(router, 'GET /chunked', 'GET /empty', 'GET /ended', 'GET /next')
      expect(out).to.include('ended')
      expect(out).to.include('NEXT')
    })

    it('middleware registered after a path was requested applies to that path', () => {
      const router = create()
      let ran = 0
      const hit = () => router.lookup({ method: 'GET', url: '/a' }, { end () {} })
      router.get('/a', (req, res, next) => next())
      hit()
      router.use((req, res, next) => { ran++; next() })
      hit()
      router.get('/a', () => { ran++ })
      hit()
      expect(ran).to.equal(3)
    })

    it('accepts thenables without a catch method', () => {
      const errors = []
      const thenable = () => ({ then (resolve) { resolve() } })
      const router = create({ errorHandler: (err) => errors.push(err), defaultRoute: thenable })
      router.get('/a', thenable)
      router.lookup({ method: 'GET', url: '/a' }, { end () {} })
      router.lookup({ method: 'GET', url: '/missing' }, { end () {} })
      expect(errors).to.deep.equal([])
    })
  })
}

it('sequential: a mount prefix with regex syntax strips what it matched', () => {
  let url
  const child = routers.sequential()
  child.use((req) => { url = req.url })
  const router = routers.sequential()
  router.use('/v(1|2)', child)
  router.lookup({ method: 'GET', url: '/v1/users' }, { end () {} })
  expect(url).to.equal('/users')
})
