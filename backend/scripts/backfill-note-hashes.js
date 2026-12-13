// One-time backfill: fill fileHash on notes uploaded before duplicate
// prevention existed, by downloading each stored file and hashing it.
//
// Dry run (default, writes nothing):
//   node scripts/backfill-note-hashes.js
// Apply:
//   node scripts/backfill-note-hashes.js --apply
//
// Notes whose hash already belongs to another note of the same user are
// reported as duplicates and left untouched (delete the extra copy in
// the app, then rerun). Run from backend/ so .env is found.
require('dotenv').config()
const crypto = require('crypto')
const mongoose = require('mongoose')
const Note = require('../models/Note')
const { getSignedUrl } = require('../services/storage/cloudinaryService')

const apply = process.argv.includes('--apply')

async function download(note) {
  const url = getSignedUrl(note.publicId, note.resourceType || 'image', note.deliveryType)
    || note.fileUrl
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set')
  await mongoose.connect(process.env.MONGODB_URI)
  const notes = await Note.find({ fileHash: { $exists: false } })
    .select('userId title publicId resourceType deliveryType fileUrl createdAt')
    .sort({ createdAt: 1 })
  console.log(`${notes.length} note(s) without a file hash. ${apply ? 'Applying.' : 'Dry run, pass --apply to write.'}`)

  let filled = 0
  let duplicates = 0
  let failed = 0
  for (const note of notes) {
    try {
      const buffer = await download(note)
      const fileHash = crypto.createHash('sha256').update(buffer).digest('hex')
      const clash = await Note.findOne({ userId: note.userId, fileHash, _id: { $ne: note._id } })
        .select('title createdAt')
      if (clash) {
        duplicates++
        console.log(`DUPLICATE  "${note.title}" (${note._id}) matches "${clash.title}" (${clash._id}); left untouched`)
        continue
      }
      if (apply) {
        await Note.updateOne({ _id: note._id, fileHash: { $exists: false } }, { $set: { fileHash } })
      }
      filled++
      console.log(`${apply ? 'FILLED   ' : 'WOULD FILL'} "${note.title}" (${note._id})`)
    } catch (err) {
      failed++
      console.log(`FAILED     "${note.title}" (${note._id}): ${err.message}`)
    }
  }
  console.log(`Done. ${filled} ${apply ? 'filled' : 'to fill'}, ${duplicates} duplicate(s) skipped, ${failed} failed.`)
  await mongoose.disconnect()
}

main().catch(async (err) => {
  console.error(err.message)
  await mongoose.disconnect().catch(() => {})
  process.exit(1)
})
