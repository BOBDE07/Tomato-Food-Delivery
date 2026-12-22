import { User } from "../models/user.model";


const getCurrentUser = async (req , res ) =>{
    try {
        const userId = req.userId ; 

        if(!userId) {
            return res.status(400).json({
                success:false, 
                message: "User id not found"
            }) ; 
        }

        const user = await User.findById(userId)

        if( !user ) {
            return res.status(400).json({
                success:false, 
                message: "User not found"
            }) ; 
        }

        return res.status(200).json({
            success: true , 
            message: 'User found successfully.',
            user
        })

    } catch (error) {
        console.log('Error while getCurrentUser: ' , error) ;
        return res.status(500).json({
            success: false , 
            message: 'Internal server error',
            user
        })
    }
}


export {
    getCurrentUser
}

