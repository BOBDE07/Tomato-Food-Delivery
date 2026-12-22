import jwt from 'jsonwebtoken';

const tokenGenerate = (userId) => {
    try {
        const token = jwt.sign(
            { userId },
            process.env.JWT_SECRET_KEY,
            { expiresIn: "30d" }
        );
        return token;
    } catch (error) {
        console.log('Error while generating the token: ', error);
        throw error; // prevents silently returning undefined if signing fails
    }
};

export default tokenGenerate;