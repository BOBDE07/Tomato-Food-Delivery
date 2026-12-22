import jwt from 'jsonwebtoken'

const isAuth = async ( req , res , next ) =>{
    try {
        const token = req.cookies.token

        if(!token ) {
            return res.status(400).json({
                success:false ,
                message: 'Token not found.'
            })
        }

        const decodeToken = jwt.verify(token, process.env.JWT_SECRET_KEY)

        if(!decodeToken) {
            return res.status(400).json({
                success: false , 
                message: 'Token not verify.'
            })
        }

        console.log(decodeToken) ; 
        req.userId = decodeToken.userId

        next() ; 
    } catch (error) {
        console.log('Error in auth Middleware: ', error); 
        return res.status(500).json({
            success: false , 
            message: 'Internal Server error.'
        })
        
    }
}

export default isAuth ;