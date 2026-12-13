const User = require('../models/User')
const { verifyAccessToken } = require('../utils/credentials')

const verifyToken = async (req, res, next) => {
  try {
    const header = req.headers.authorization
    if (!header?.startsWith('Bearer '))
      return res.status(401).json({ success: false, error: 'No token provided' })

    const token = header.split(' ')[1]
    const decoded = verifyAccessToken(token)

    const user = await User.findById(decoded._id).select('-passwordHash -refreshTokenHash -prevRefreshTokenHash -prevRefreshTokenRotatedAt')
    if (!user)
      return res.status(401).json({ success: false, error: 'User not found' })
    if ((decoded.tv ?? 0) !== (user.tokenVersion ?? 0))
      return res.status(401).json({ success: false, error: 'Session expired' })

    req.user = user
    next()
  } catch {
    return res.status(401).json({ success: false, error: 'Invalid or expired token' })
  }
}

module.exports = { verifyToken }
